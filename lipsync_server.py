#!/usr/bin/env python3
"""Bot Lip-Sync Studio — Sync Labs only, persistent history."""

import base64
import hashlib
import json
import mimetypes
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
import wave

from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent

SYNC_API_KEY = os.environ.get("SYNC_API_KEY", "").strip()
SYNC_BASE = "https://api.sync.so/v2"

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8080"))

MAX_BODY = 40 * 1024 * 1024
MAX_IMAGE = 8 * 1024 * 1024
MAX_AUDIO = 18 * 1024 * 1024
MAX_SYNC_DURATION = 15.0

DATA_DIR = Path(
    os.environ.get(
        "DATA_DIR",
        "/var/data" if Path("/var/data").exists()
        else str(ROOT / "data")
    )
)

VIDEOS_DIR = DATA_DIR / "lipsync_videos"
DB_PATH = DATA_DIR / "lipsync_history.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
VIDEOS_DIR.mkdir(parents=True, exist_ok=True)

DB_LOCK = threading.RLock()

IMAGE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp"
}

AUDIO_TYPES = {
    "audio/mpeg",
    "audio/mp3",
    "audio/wav",
    "audio/wave",
    "audio/x-wav",
    "audio/mp4",
    "audio/aac",
    "audio/ogg",
    "audio/opus",
    "audio/x-m4a",
    "audio/m4a"
}

TERMINAL = {
    "COMPLETED",
    "NO_OP",
    "FAILED",
    "REJECTED"
}


class APIError(Exception):

    def __init__(self, message, status=400, details=None):
        super().__init__(message)
        self.status = status
        self.details = details


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def db():

    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row

    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")

    return conn


def init_db():

    with DB_LOCK, db() as con:

        con.execute("""
        CREATE TABLE IF NOT EXISTS lipsync_history (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            request_id TEXT UNIQUE NOT NULL,

            idempotency_key TEXT,

            created_at TEXT NOT NULL,

            updated_at TEXT NOT NULL,

            status TEXT NOT NULL,

            stage TEXT,

            progress REAL,

            audio_name TEXT,

            image_name TEXT,

            audio_duration REAL,

            video_path TEXT,

            video_url TEXT,

            error TEXT,

            provider_id TEXT NOT NULL

        )
        """)

        con.execute("""
        CREATE TABLE IF NOT EXISTS lipsync_quotes (

            quote_id TEXT PRIMARY KEY,

            created_at TEXT NOT NULL,

            fingerprint TEXT NOT NULL,

            duration REAL NOT NULL,

            estimate_json TEXT NOT NULL,

            used INTEGER NOT NULL DEFAULT 0

        )
        """)

        con.execute("""
        CREATE INDEX IF NOT EXISTS idx_history_created
        ON lipsync_history(created_at DESC)
        """)

        con.execute("""
        CREATE INDEX IF NOT EXISTS idx_history_idempotency
        ON lipsync_history(idempotency_key)
        """)


def json_request(
    method,
    url,
    payload=None,
    headers=None,
    raw=None,
    timeout=90
):

    h = dict(headers or {})
    data = raw

    if payload is not None:

        data = json.dumps(payload).encode("utf-8")
        h.setdefault("Content-Type", "application/json")

    req = urllib.request.Request(
        url,
        data=data,
        headers=h,
        method=method
    )

    try:

        with urllib.request.urlopen(req, timeout=timeout) as response:

            body = response.read()

            if not body:
                return {}

            try:
                return json.loads(body.decode("utf-8"))
            except Exception:
                return {
                    "raw": body.decode("utf-8", "replace")
                }

    except urllib.error.HTTPError as exc:

        body = exc.read().decode("utf-8", "replace")

        try:
            detail = json.loads(body)
        except Exception:
            detail = {"message": body[:2000]}

        message = (
            detail.get("message")
            or detail.get("error")
            or detail.get("detail")
            or f"HTTP {exc.code}"
        )

        raise APIError(str(message), exc.code, detail)

    except urllib.error.URLError as exc:

        raise APIError(
            f"Мрежова грешка: {exc}",
            502
        )


def sync_request(
    method,
    path,
    payload=None,
    raw=None,
    headers=None,
    timeout=90
):

    if not SYNC_API_KEY:

        raise APIError(
            "Липсва SYNC_API_KEY в настройките на сървъра.",
            500
        )

    h = {
        "x-api-key": SYNC_API_KEY
    }

    h.update(headers or {})

    return json_request(
        method,
        SYNC_BASE + path,
        payload=payload,
        raw=raw,
        headers=h,
        timeout=timeout
    )


def decode_data_uri(
    value,
    allowed_types,
    max_size,
    label
):

    if not isinstance(value, str) or not value:
        raise APIError(f"Липсва файл: {label}.")

    match = re.match(
        r"^data:([^;,]+);base64,(.+)$",
        value,
        re.S
    )

    if not match:
        raise APIError(
            f"Невалиден формат на {label}."
        )

    mime = match.group(1).lower().strip()

    if mime not in allowed_types:
        raise APIError(
            f"Неподдържан формат за {label}: {mime}."
        )

    try:
        data = base64.b64decode(
            match.group(2),
            validate=True
        )
    except Exception:
        raise APIError(
            f"Невалидни base64 данни за {label}."
        )

    if not data:
        raise APIError(f"{label} е празен.")

    if len(data) > max_size:
        raise APIError(f"{label} е твърде голям.")

    return data, mime


def audio_duration_seconds(data, mime):

    suffix = mimetypes.guess_extension(mime) or ".audio"

    with tempfile.NamedTemporaryFile(
        suffix=suffix,
        delete=False
    ) as tmp:

        tmp.write(data)
        name = tmp.name

    try:

        if mime in {
            "audio/wav",
            "audio/wave",
            "audio/x-wav"
        }:

            try:

                with wave.open(name, "rb") as wav:

                    return (
                        wav.getnframes()
                        / float(wav.getframerate())
                    )

            except Exception:
                pass

        try:

            result = subprocess.run(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    name
                ],
                capture_output=True,
                text=True,
                timeout=15
            )

            if result.returncode == 0:

                return float(
                    result.stdout.strip()
                )

        except Exception:
            pass

        raise APIError(
            "Не успях да определя продължителността "
            "на аудиото. Провери дали ffprobe е инсталиран."
        )

    finally:

        try:
            os.unlink(name)
        except OSError:
            pass


def sync_upload(data, mime, filename, asset_type):

    presign = sync_request(
        "POST",
        "/assets/upload",
        {
            "fileName": filename,
            "contentType": mime,
            "size": len(data)
        }
    )

    upload_url = presign.get("uploadUrl")
    canonical_url = presign.get("url")

    if not upload_url or not canonical_url:

        raise APIError(
            "Sync Labs не върна адрес за качване.",
            502,
            presign
        )

    json_request(
        "PUT",
        upload_url,
        raw=data,
        headers={
            "Content-Type": mime
        },
        timeout=180
    )

    asset = sync_request(
        "POST",
        "/assets",
        {
            "url": canonical_url,
            "type": asset_type,
            "name": filename
        }
    )

    asset_id = asset.get("id")

    if not asset_id:

        raise APIError(
            "Sync Labs не върна asset ID.",
            502,
            asset
        )

    return asset_id


def sync_estimate(duration):

    return sync_request(
        "POST",
        "/generations/estimate",
        {
            "model": "sync-3",
            "duration": duration
        }
    )


def sync_create(
    image_asset_id,
    audio_asset_id,
    idempotency_key
):

    payload = {

        "model": "sync-3",

        "input": [
            {
                "type": "image",
                "assetId": image_asset_id
            },
            {
                "type": "audio",
                "assetId": audio_asset_id
            }
        ],

        "options": {
            "sync_mode": "bounce"
        }
    }

    return sync_request(
        "POST",
        "/generate",
        payload,
        headers={
            "Idempotency-Key": idempotency_key
        },
        timeout=120
    )


def sync_generation(provider_id):

    return sync_request(
        "GET",
        f"/generate/{urllib.parse.quote(provider_id)}?include=progress",
        timeout=30
    )


def safe_video_url(url):

    if not isinstance(url, str):
        return None

    parsed = urllib.parse.urlparse(url)

    if parsed.scheme != "https" or not parsed.netloc:
        return None

    host = parsed.hostname or ""

    if not (
        host == "sync.so"
        or host.endswith(".sync.so")
    ):
        return None

    return url


def download_video(url, request_id):

    url = safe_video_url(url)

    if not url:
        raise APIError(
            "Sync Labs върна невалиден адрес на видеото.",
            502
        )

    target = VIDEOS_DIR / f"{request_id}.mp4"

    fd, temp_path = tempfile.mkstemp(
        prefix=f"{request_id}-",
        suffix=".part",
        dir=str(VIDEOS_DIR)
    )

    os.close(fd)

    try:

        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "BotLipSync/3.0"
            }
        )

        with urllib.request.urlopen(
            req,
            timeout=180
        ) as response:

            with open(temp_path, "wb") as out:
                shutil.copyfileobj(response, out)

        if os.path.getsize(temp_path) < 1000:

            raise APIError(
                "Изтегленото видео изглежда празно.",
                502
            )

        os.replace(temp_path, target)

        return str(target)

    finally:

        try:
            if os.path.exists(temp_path):
                os.unlink(temp_path)
        except OSError:
            pass


def get_history_row(request_id):

    with DB_LOCK, db() as con:

        return con.execute(
            """
            SELECT *
            FROM lipsync_history
            WHERE request_id=?
            """,
            (request_id,)
        ).fetchone()


def update_job_from_provider(request_id, provider):

    status = str(
        provider.get("status") or "PENDING"
    ).upper()

    progress_obj = provider.get("progress") or {}

    stage = progress_obj.get("stage")
    percent = progress_obj.get("percent")

    try:
        percent = (
            float(percent)
            if percent is not None
            else None
        )
    except (TypeError, ValueError):
        percent = None

    output_url = provider.get("outputUrl")
    error = provider.get("error")

    with DB_LOCK, db() as con:

        row = con.execute(
            """
            SELECT *
            FROM lipsync_history
            WHERE request_id=?
            """,
            (request_id,)
        ).fetchone()

        if not row:
            return None

        con.execute(
            """
            UPDATE lipsync_history

            SET status=?,
                stage=?,
                progress=?,
                video_url=COALESCE(?, video_url),
                error=?,
                updated_at=?

            WHERE request_id=?
            """,
            (
                status,
                stage,
                percent,
                output_url,
                error,
                now_iso(),
                request_id
            )
        )

        row = con.execute(
            """
            SELECT *
            FROM lipsync_history
            WHERE request_id=?
            """,
            (request_id,)
        ).fetchone()

    if (
        status == "COMPLETED"
        and output_url
        and not row["video_path"]
    ):

        try:

            local_path = download_video(
                output_url,
                request_id
            )

            with DB_LOCK, db() as con:

                con.execute(
                    """
                    UPDATE lipsync_history
                    SET video_path=?, updated_at=?
                    WHERE request_id=?
                    """,
                    (
                        local_path,
                        now_iso(),
                        request_id
                    )
                )

            row = get_history_row(request_id)

        except Exception as exc:

            with DB_LOCK, db() as con:

                con.execute(
                    """
                    UPDATE lipsync_history
                    SET error=?, updated_at=?
                    WHERE request_id=?
                    """,
                    (
                        f"Видеото е готово, но локалното копие не се запази: {exc}",
                        now_iso(),
                        request_id
                    )
                )

            row = get_history_row(request_id)

    return row


def row_dict(row):

    if not row:
        return None

    video_exists = bool(
        row["video_path"]
        and Path(row["video_path"]).is_file()
    )

    return {

        "id": row["request_id"],

        "request_id": row["request_id"],

        "created_at": row["created_at"],

        "updated_at": row["updated_at"],

        "status": row["status"],

        "stage": row["stage"],

        "progress": row["progress"],

        "audio_name": row["audio_name"],

        "image_name": row["image_name"],

        "audio_duration": row["audio_duration"],

        "has_video": (
            video_exists
            or bool(row["video_url"])
        ),

        "video_url": (
            "/api/lipsync/history/video?id="
            + urllib.parse.quote(row["request_id"])
            if video_exists
            else None
        ),

        "error": row["error"]
    }


class Handler(BaseHTTPRequestHandler):

    server_version = "BotLipSync/3.0"

    def send_json(self, status, data):

        body = json.dumps(
            data,
            ensure_ascii=False
        ).encode("utf-8")

        self.send_response(status)

        self.send_header(
            "Content-Type",
            "application/json; charset=utf-8"
        )

        self.send_header(
            "Content-Length",
            str(len(body))
        )

        self.send_header(
            "Cache-Control",
            "no-store"
        )

        self.end_headers()

        self.wfile.write(body)

    def read_json_body(self):

        try:
            length = int(
                self.headers.get("Content-Length", "0")
            )
        except ValueError:
            raise APIError("Невалиден Content-Length.")

        if length <= 0 or length > MAX_BODY:

            raise APIError(
                "Невалиден или твърде голям размер на заявката.",
                413
            )

        try:

            return json.loads(
                self.rfile.read(length).decode("utf-8")
            )

        except Exception:

            raise APIError("Невалидно JSON съдържание.")

    def handle_error(self, exc):

        if isinstance(exc, APIError):

            self.send_json(
                exc.status,
                {
                    "ok": False,
                    "error": str(exc),
                    "details": exc.details
                }
            )

        else:

            self.send_json(
                500,
                {
                    "ok": False,
                    "error": str(exc)
                }
            )

    def do_POST(self):

        try:

            path = urllib.parse.urlparse(
                self.path
            ).path

            if path == "/api/lipsync/estimate":

                body = self.read_json_body()

                audio_value = (
                    body.get("audio")
                    or body.get("audio_data")
                    or body.get("audioData")
                )

                audio_data, audio_mime = decode_data_uri(
                    audio_value,
                    AUDIO_TYPES,
                    MAX_AUDIO,
                    "Аудиото"
                )

                duration = audio_duration_seconds(
                    audio_data,
                    audio_mime
                )

                if (
                    duration <= 0
                    or duration > MAX_SYNC_DURATION
                ):

                    raise APIError(
                        f"Аудиото трябва да е до {MAX_SYNC_DURATION:g} секунди."
                    )

                fingerprint = hashlib.sha256(
                    audio_data
                ).hexdigest()

                estimate = sync_estimate(duration)

                quote_id = str(uuid.uuid4())

                with DB_LOCK, db() as con:

                    con.execute(
                        """
                        INSERT INTO lipsync_quotes(
                            quote_id,
                            created_at,
                            fingerprint,
                            duration,
                            estimate_json,
                            used
                        )
                        VALUES(?,?,?,?,?,0)
                        """,
                        (
                            quote_id,
                            now_iso(),
                            fingerprint,
                            duration,
                            json.dumps(
                                estimate,
                                ensure_ascii=False
                            )
                        )
                    )

                self.send_json(
                    200,
                    {
                        "ok": True,
                        "quote_id": quote_id,
                        "quoteId": quote_id,
                        "duration": duration,
                        "estimate": estimate,
                        **estimate
                    }
                )

                return

            if path == "/api/lipsync":

                body = self.read_json_body()

                image_value = (
                    body.get("image")
                    or body.get("image_data")
                    or body.get("imageData")
                )

                audio_value = (
                    body.get("audio")
                    or body.get("audio_data")
                    or body.get("audioData")
                )

                image_data, image_mime = decode_data_uri(
                    image_value,
                    IMAGE_TYPES,
                    MAX_IMAGE,
                    "Снимката"
                )

                audio_data, audio_mime = decode_data_uri(
                    audio_value,
                    AUDIO_TYPES,
                    MAX_AUDIO,
                    "Аудиото"
                )

                duration = audio_duration_seconds(
                    audio_data,
                    audio_mime
                )

                if (
                    duration <= 0
                    or duration > MAX_SYNC_DURATION
                ):

                    raise APIError(
                        f"Аудиото трябва да е до {MAX_SYNC_DURATION:g} секунди."
                    )

                quote_id = (
                    body.get("quote_id")
                    or body.get("quoteId")
                )

                confirmed = (
                    body.get("cost_confirmed")
                    or body.get("costConfirmed")
                    or body.get("confirmed")
                )

                if not confirmed:
                    raise APIError(
                        "Потвърди цената преди генериране."
                    )

                if not quote_id:
                    raise APIError(
                        "Липсва потвърдена ценова оферта. Направи нова оценка."
                    )

                with DB_LOCK, db() as con:

                    quote = con.execute(
                        """
                        SELECT *
                        FROM lipsync_quotes
                        WHERE quote_id=?
                        """,
                        (quote_id,)
                    ).fetchone()

                    if not quote or quote["used"]:

                        raise APIError(
                            "Ценовата оферта липсва или вече е използвана."
                        )

                    if abs(
                        float(quote["duration"]) - duration
                    ) > 0.25:

                        raise APIError(
                            "Аудиото е различно от това, за което е направена оценката."
                        )

                    con.execute(
                        """
                        UPDATE lipsync_quotes
                        SET used=1
                        WHERE quote_id=?
                        """,
                        (quote_id,)
                    )

                idempotency_key = str(
                    body.get("idempotency_key")
                    or body.get("idempotencyKey")
                    or uuid.uuid4()
                )

                idempotency_key = re.sub(
                    r"[^A-Za-z0-9._~-]",
                    "-",
                    idempotency_key
                )[:120]

                with DB_LOCK, db() as con:

                    existing = con.execute(
                        """
                        SELECT *
                        FROM lipsync_history
                        WHERE idempotency_key=?
                        ORDER BY id DESC
                        LIMIT 1
                        """,
                        (idempotency_key,)
                    ).fetchone()

                if existing:

                    self.send_json(
                        200,
                        {
                            "ok": True,
                            "request_id": existing["request_id"],
                            "requestId": existing["request_id"],
                            "status": existing["status"],
                            "reused": True
                        }
                    )

                    return

                image_name = Path(
                    body.get("image_name")
                    or body.get("imageName")
                    or "portrait.jpg"
                ).name[:180]

                audio_name = Path(
                    body.get("audio_name")
                    or body.get("audioName")
                    or "audio"
                ).name[:180]

                image_ext = (
                    mimetypes.guess_extension(image_mime)
                    or ".jpg"
                )

                audio_ext = (
                    mimetypes.guess_extension(audio_mime)
                    or ".audio"
                )

                image_asset = sync_upload(
                    image_data,
                    image_mime,
                    f"{uuid.uuid4().hex}{image_ext}",
                    "IMAGE"
                )

                audio_asset = sync_upload(
                    audio_data,
                    audio_mime,
                    f"{uuid.uuid4().hex}{audio_ext}",
                    "AUDIO"
                )

                provider = sync_create(
                    image_asset,
                    audio_asset,
                    idempotency_key
                )

                provider_id = provider.get("id")

                if not provider_id:

                    raise APIError(
                        "Sync Labs не върна ID на генерирането.",
                        502,
                        provider
                    )

                request_id = str(uuid.uuid4())

                status = str(
                    provider.get("status") or "PENDING"
                ).upper()

                progress = (
                    provider.get("progress") or {}
                ).get("percent")

                with DB_LOCK, db() as con:

                    con.execute(
                        """
                        INSERT INTO lipsync_history(
                            request_id,
                            idempotency_key,
                            created_at,
                            updated_at,
                            status,
                            stage,
                            progress,
                            audio_name,
                            image_name,
                            audio_duration,
                            video_url,
                            error,
                            provider_id
                        )
                        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        (
                            request_id,
                            idempotency_key,
                            now_iso(),
                            now_iso(),
                            status,
                            (
                                provider.get("progress") or {}
                            ).get("stage"),
                            progress,
                            audio_name,
                            image_name,
                            duration,
                            provider.get("outputUrl"),
                            provider.get("error"),
                            provider_id
                        )
                    )

                self.send_json(
                    200,
                    {
                        "ok": True,
                        "request_id": request_id,
                        "requestId": request_id,
                        "status": status,
                        "provider_id": provider_id
                    }
                )

                return

            self.send_json(
                404,
                {
                    "ok": False,
                    "error": "Непознат API адрес."
                }
            )

        except Exception as exc:
            self.handle_error(exc)

    def do_GET(self):

        try:

            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path

            params = urllib.parse.parse_qs(
                parsed.query
            )

            if path == "/api/health":

                self.send_json(
                    200,
                    {
                        "ok": True,
                        "service": "Bot Lip-Sync Studio",
                        "provider": "sync_only",
                        "server_version": "3.0",
                        "database": str(DB_PATH)
                    }
                )

                return

            if path == "/api/lipsync/history":

                with DB_LOCK, db() as con:

                    rows = con.execute(
                        """
                        SELECT *
                        FROM lipsync_history
                        ORDER BY id DESC
                        LIMIT 200
                        """
                    ).fetchall()

                items = [
                    row_dict(row)
                    for row in rows
                ]

                self.send_json(
                    200,
                    {
                        "ok": True,
                        "items": items,
                        "history": items
                    }
                )

                return

            if path == "/api/lipsync/history/video":

                request_id = (
                    params.get("id") or [""]
                )[0]

                row = get_history_row(request_id)

                if not row:
                    raise APIError(
                        "Записът не е намерен.",
                        404
                    )

                video_path = row["video_path"]

                if (
                    not video_path
                    or not Path(video_path).is_file()
                ):

                    if row["video_url"]:

                        video_path = download_video(
                            row["video_url"],
                            request_id
                        )

                        with DB_LOCK, db() as con:

                            con.execute(
                                """
                                UPDATE lipsync_history
                                SET video_path=?, updated_at=?
                                WHERE request_id=?
                                """,
                                (
                                    video_path,
                                    now_iso(),
                                    request_id
                                )
                            )

                    else:

                        raise APIError(
                            "Видеото още не е готово или вече не е налично.",
                            404
                        )

                self.send_file(
                    Path(video_path),
                    "video/mp4",
                    f"{request_id}.mp4"
                )

                return

            if path == "/api/lipsync/history/delete":

                request_id = (
                    params.get("id") or [""]
                )[0]

                if not request_id:
                    raise APIError("Липсва ID на записа.")

                with DB_LOCK, db() as con:

                    row = con.execute(
                        """
                        SELECT video_path
                        FROM lipsync_history
                        WHERE request_id=?
                        """,
                        (request_id,)
                    ).fetchone()

                    if not row:
                        raise APIError(
                            "Записът не е намерен.",
                            404
                        )

                    if row["video_path"]:

                        try:
                            Path(
                                row["video_path"]
                            ).unlink(missing_ok=True)
                        except OSError:
                            pass

                    con.execute(
                        """
                        DELETE FROM lipsync_history
                        WHERE request_id=?
                        """,
                        (request_id,)
                    )

                self.send_json(
                    200,
                    {
                        "ok": True,
                        "deleted": request_id
                    }
                )

                return

            if path == "/api/lipsync/status":

                request_id = (
                    params.get("id")
                    or params.get("request_id")
                    or [""]
                )[0]

                if not request_id:
                    raise APIError(
                        "Липсва ID на заявката."
                    )

                row = get_history_row(request_id)

                if not row:
                    raise APIError(
                        "Заявката не е намерена в историята.",
                        404
                    )

                provider = sync_generation(
                    row["provider_id"]
                )

                updated = update_job_from_provider(
                    request_id,
                    provider
                )

                item = row_dict(updated)

                self.send_json(
                    200,
                    {
                        "ok": True,
                        **item,
                        "request_id": request_id,
                        "requestId": request_id,
                        "provider": provider
                    }
                )

                return

            if path == "/api/lipsync/result":

                request_id = (
                    params.get("id")
                    or params.get("request_id")
                    or [""]
                )[0]

                if not request_id:
                    raise APIError(
                        "Липсва ID на заявката."
                    )

                row = get_history_row(request_id)

                if not row:
                    raise APIError(
                        "Заявката не е намерена.",
                        404
                    )

                if row["status"] not in TERMINAL:

                    provider = sync_generation(
                        row["provider_id"]
                    )

                    row = update_job_from_provider(
                        request_id,
                        provider
                    )

                item = row_dict(row)

                self.send_json(
                    200,
                    {
                        "ok": True,
                        **item,
                        "request_id": request_id,
                        "requestId": request_id,
                        "outputUrl": (
                            item["video_url"]
                            or row["video_url"]
                        )
                    }
                )

                return

            if path == "/api/lipsync/download":

                request_id = (
                    params.get("id")
                    or params.get("request_id")
                    or [""]
                )[0]

                if not request_id:
                    raise APIError(
                        "Липсва ID на заявката."
                    )

                row = get_history_row(request_id)

                if not row:
                    raise APIError(
                        "Заявката не е намерена.",
                        404
                    )

                video_path = row["video_path"]

                if (
                    not video_path
                    or not Path(video_path).is_file()
                ):

                    if not row["video_url"]:

                        provider = sync_generation(
                            row["provider_id"]
                        )

                        row = update_job_from_provider(
                            request_id,
                            provider
                        )

                        video_path = (
                            row["video_path"]
                            if row else None
                        )

                    if (
                        not video_path
                        and row
                        and row["video_url"]
                    ):

                        video_path = download_video(
                            row["video_url"],
                            request_id
                        )

                        with DB_LOCK, db() as con:

                            con.execute(
                                """
                                UPDATE lipsync_history
                                SET video_path=?, updated_at=?
                                WHERE request_id=?
                                """,
                                (
                                    video_path,
                                    now_iso(),
                                    request_id
                                )
                            )

                if (
                    not video_path
                    or not Path(video_path).is_file()
                ):

                    raise APIError(
                        "Видеото още не е готово.",
                        404
                    )

                self.send_file(
                    Path(video_path),
                    "video/mp4",
                    f"{request_id}.mp4"
                )

                return

            self.serve_static(path)

        except Exception as exc:
            self.handle_error(exc)

    def send_file(
        self,
        file_path,
        content_type,
        download_name=None
    ):

        size = file_path.stat().st_size

        self.send_response(200)

        self.send_header(
            "Content-Type",
            content_type
        )

        self.send_header(
            "Content-Length",
            str(size)
        )

        self.send_header(
            "Cache-Control",
            "no-store"
        )

        if download_name:

            safe_name = re.sub(
                r"[^A-Za-z0-9._-]",
                "_",
                download_name
            )

            self.send_header(
                "Content-Disposition",
                f'attachment; filename="{safe_name}"'
            )

        self.end_headers()

        with open(file_path, "rb") as f:
            shutil.copyfileobj(f, self.wfile)

    def serve_static(self, url_path):

        decoded = urllib.parse.unquote(
            url_path or "/"
        )

        if decoded in {"", "/"}:
            decoded = "/index.html"

        target = (
            ROOT / decoded.lstrip("/")
        ).resolve()

        if (
            ROOT.resolve() not in target.parents
            and target != ROOT.resolve()
        ):

            self.send_json(
                403,
                {
                    "ok": False,
                    "error": "Forbidden"
                }
            )

            return

        if not target.is_file():

            self.send_json(
                404,
                {
                    "ok": False,
                    "error": "Not found"
                }
            )

            return

        mime, _ = mimetypes.guess_type(
            str(target)
        )

        mime = mime or "application/octet-stream"

        if (
            mime.startswith("text/")
            or mime in {
                "application/javascript",
                "application/json"
            }
        ):

            mime += "; charset=utf-8"

        self.send_file(
            target,
            mime
        )

    def log_message(self, fmt, *args):

        print(
            f"[{self.log_date_time_string()}] "
            f"{self.address_string()} {fmt % args}"
        )


if __name__ == "__main__":

    init_db()

    print(
        f"Bot Lip-Sync Studio Sync-only server on {HOST}:{PORT}"
    )

    print(
        f"Persistent data directory: {DATA_DIR}"
    )

    ThreadingHTTPServer(
        (HOST, PORT),
        Handler
    ).serve_forever()
