
#!/usr/bin/env python3
"""Backend for Bot Lip-Sync Studio: fal.ai + Sync Labs."""

import base64
import hashlib
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent

FAL_MODEL = "fal-ai/sync-lipsync/v3/image-to-video"
FAL_KEY = os.environ.get("FAL_KEY", "").strip()
SYNC_API_KEY = os.environ.get("SYNC_API_KEY", "").strip()
SYNC_BASE = "https://api.sync.so/v2"

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8080"))

MAX_BODY = 40 * 1024 * 1024
MAX_IMAGE = 8 * 1024 * 1024
MAX_AUDIO = 18 * 1024 * 1024
MAX_SYNC_DURATION = 15.0

# Temporary in-memory protection. Render restarts clear these records.
SYNC_QUOTES = {}
SYNC_JOBS = {}

IMAGE_TYPES = {"image/jpeg"}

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
    "audio/m4a",
}


class APIError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def json_request(url, method="GET", payload=None, headers=None, timeout=180):
    data = None
    request_headers = {
        "Accept": "application/json",
        "User-Agent": "Bot-LipSync-Studio/2.0",
    }

    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        request_headers["Content-Type"] = "application/json"

    if headers:
        request_headers.update(headers)

    req = urllib.request.Request(
        url, data=data, method=method, headers=request_headers
    )

    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            raw = response.read()

        if not raw:
            return {}

        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise APIError("Външната услуга върна невалиден JSON.")

    except urllib.error.HTTPError as exc:
        detail = exc.read(4000).decode("utf-8", "replace")
        try:
            parsed = json.loads(detail)
            if isinstance(parsed, dict):
                detail = (
                    parsed.get("message")
                    or parsed.get("detail")
                    or parsed.get("error")
                    or detail
                )
        except (json.JSONDecodeError, UnicodeDecodeError):
            pass

        raise APIError(
            f"Външната услуга върна HTTP {exc.code}: {str(detail)[:700]}",
            exc.code,
        )

    except urllib.error.URLError as exc:
        raise APIError("Няма връзка с външната услуга: " + str(exc.reason))

    except TimeoutError:
        raise APIError("Връзката изтече по време на изчакване.")


def fal_request(url, method="GET", payload=None, timeout=180):
    if not FAL_KEY:
        raise APIError("На сървъра не е зададен FAL_KEY.", 503)

    return json_request(
        url,
        method,
        payload,
        headers={"Authorization": "Key " + FAL_KEY},
        timeout=timeout,
    )


def sync_request(url, method="GET", payload=None, extra_headers=None, timeout=180):
    if not SYNC_API_KEY:
        raise APIError("На сървъра не е зададен SYNC_API_KEY.", 503)

    headers = {"x-api-key": SYNC_API_KEY}
    if extra_headers:
        headers.update(extra_headers)

    return json_request(
        url, method, payload, headers=headers, timeout=timeout
    )


def decode_data_uri(value, allowed_types, max_bytes):
    if not isinstance(value, str) or not value.startswith("data:") or "," not in value:
        raise ValueError("Липсва валиден файл.")

    header, encoded = value.split(",", 1)
    match = re.fullmatch(r"data:([^;]+);base64", header, re.IGNORECASE)

    if not match or match.group(1).lower() not in allowed_types:
        raise ValueError("Неподдържан файлов формат.")

    if len(encoded) > (max_bytes * 4 // 3 + 16):
        raise ValueError("Файлът е твърде голям.")

    try:
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError, base64.binascii.Error):
        raise ValueError("Файлът е повреден или не е валиден Base64.")

    if not raw:
        raise ValueError("Файлът е празен.")

    if len(raw) > max_bytes:
        raise ValueError("Файлът е твърде голям.")

    return match.group(1).lower(), raw


def audio_duration_seconds(content_type, raw):
    """Measure audio duration. Never guess when measurement is unavailable."""

    # WAV can be measured with Python's standard library.
    if content_type in {
        "audio/wav", "audio/wave", "audio/x-wav"
    }:
        try:
            import io
            with wave.open(io.BytesIO(raw), "rb") as wav:
                rate = wav.getframerate()
                frames = wav.getnframes()
                if rate <= 0:
                    raise ValueError("Невалидна честота на WAV файла.")
                return frames / float(rate)
        except Exception as exc:
            raise ValueError("Не мога да прочета WAV файла: " + str(exc))

    # Other formats require ffprobe. Do not trust browser-reported duration.
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise ValueError(
            "Сървърът няма ffprobe и не може да провери продължителността "
            "на този аудио формат. Използвай WAV или изчакай да добавим "
            "поддръжка за проверка на този формат."
        )

    extensions = {
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
        "audio/mp4": ".m4a",
        "audio/x-m4a": ".m4a",
        "audio/m4a": ".m4a",
        "audio/aac": ".aac",
        "audio/ogg": ".ogg",
        "audio/opus": ".opus",
    }
    suffix = extensions.get(content_type, ".audio")

    try:
        with tempfile.NamedTemporaryFile(suffix=suffix) as tmp:
            tmp.write(raw)
            tmp.flush()

            result = subprocess.run(
                [
                    ffprobe,
                    "-v", "error",
                    "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1",
                    tmp.name,
                ],
                capture_output=True,
                text=True,
                timeout=20,
            )

        if result.returncode != 0:
            raise ValueError("ffprobe не успя да прочете аудиото.")

        duration = float(result.stdout.strip())
        if duration <= 0:
            raise ValueError("Невалидна продължителност на аудиото.")

        return duration

    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Неуспешна проверка на аудиото: " + str(exc))


def sync_upload(raw, content_type, asset_type, filename):
    """Upload bytes using Sync's signed URL. API key is never sent to that URL."""

    info = sync_request(
        SYNC_BASE + "/assets/upload",
        "POST",
        {
            "fileName": filename,
            "contentType": content_type,
            "size": len(raw),
        },
    )

    upload_url = info.get("uploadUrl")
    public_url = info.get("url")

    if not isinstance(upload_url, str) or not isinstance(public_url, str):
        raise APIError("Sync Labs не върна адрес за качване.")

    parsed = urllib.parse.urlparse(upload_url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise APIError("Sync Labs върна невалиден адрес за качване.")

    req = urllib.request.Request(
        upload_url,
        data=raw,
        method="PUT",
        headers={"Content-Type": content_type},
    )

    try:
        with urllib.request.urlopen(req, timeout=180) as response:
            response.read(1000)
    except Exception as exc:
        raise APIError("Качването към Sync Labs не успя: " + str(exc))

    registered = sync_request(
        SYNC_BASE + "/assets",
        "POST",
        {"url": public_url, "type": asset_type},
    )

    asset_id = registered.get("id")
    if not isinstance(asset_id, str) or not asset_id:
        raise APIError("Sync Labs не върна ID на качения файл.")

    return asset_id


def sync_estimate(duration):
    return sync_request(
        SYNC_BASE + "/generations/estimate",
        "POST",
        {"model": "sync-3", "duration": duration},
    )


def sync_create(image_id, audio_id, idempotency_key):
    return sync_request(
        SYNC_BASE + "/generate",
        "POST",
        {
            "model": "sync-3",
            "input": [
                {"type": "image", "assetId": image_id},
                {"type": "audio", "assetId": audio_id},
            ],
            "options": {"sync_mode": "bounce"},
        },
        extra_headers={"Idempotency-Key": idempotency_key},
        timeout=180,
    )


def sync_generation(generation_id):
    safe_id = urllib.parse.quote(generation_id, safe="")
    return sync_request(
        SYNC_BASE + "/generate/" + safe_id + "?wait=true&timeout=10",
        "GET",
        timeout=30,
    )


def safe_video_url(url):
    if not isinstance(url, str):
        return False
    parsed = urllib.parse.urlparse(url)
    return parsed.scheme == "https" and bool(parsed.hostname)


class Handler(BaseHTTPRequestHandler):
    server_version = "BotLipSync/2.0"

    def send_json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def read_json_body(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValueError("Невалиден размер на заявката.")

        if size <= 0 or size > MAX_BODY:
            raise ValueError("Заявката е празна или надвишава 40 MB.")

        raw = self.rfile.read(size)
        if len(raw) != size:
            raise ValueError("Заявката не е получена изцяло.")

        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError("Получените данни не са валиден JSON.")

        if not isinstance(data, dict):
            raise ValueError("Невалиден формат на заявката.")

        return data

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path

        if path not in ("/api/lipsync", "/api/lipsync/estimate"):
            self.send_json(404, {"error": "Няма такъв API адрес."})
            return

        try:
            data = self.read_json_body()
            provider = str(data.get("provider", "fal")).lower()

            if provider == "sync":
                if not SYNC_API_KEY:
                    raise APIError("Sync Labs не е конфигуриран на сървъра.", 503)

                audio_type, audio_raw = decode_data_uri(
                    data.get("audio_data"), AUDIO_TYPES, MAX_AUDIO
                )
                duration = audio_duration_seconds(audio_type, audio_raw)

                if duration > MAX_SYNC_DURATION:
                    raise ValueError(
                        f"Аудиото е {duration:.1f} секунди. "
                        "Sync Labs е ограничен до 15 секунди."
                    )

                if path == "/api/lipsync/estimate":
                    image_type, image_raw = decode_data_uri(
                        data.get("image_data"), IMAGE_TYPES, MAX_IMAGE
                    )

                    estimate = sync_estimate(duration)
                    estimate_id = str(uuid.uuid4())

                    fingerprint = hashlib.sha256(
                        image_raw + b"|" + audio_raw
                    ).hexdigest()

                    SYNC_QUOTES[estimate_id] = {
                        "fingerprint": fingerprint,
                        "duration": duration,
                        "estimate": estimate,
                    }

                    self.send_json(
                        200,
                        {
                            "provider": "sync",
                            "estimate_id": estimate_id,
                            "duration": round(duration, 2),
                            "estimated_cost": estimate.get(
                                "estimatedGenerationCost"
                            ),
                            "estimated_credits": estimate.get(
                                "estimatedCredits"
                            ),
                            "estimated_frames": estimate.get(
                                "estimatedFrameCount"
                            ),
                            "message": "Това е предварителна оценка, не е стартирано генериране.",
                        },
                    )
                    return

                # Generation requires a separate explicit confirmation.
                if data.get("cost_confirmed") is not True:
                    raise ValueError(
                        "Преди генериране трябва изрично да потвърдиш показаната цена."
                    )

                estimate_id = data.get("estimate_id")
                quote = SYNC_QUOTES.get(estimate_id)

                if not quote:
                    raise ValueError(
                        "Оценката липсва или сървърът е рестартиран. "
                        "Направи нова проверка на цената."
                    )

                image_type, image_raw = decode_data_uri(
                    data.get("image_data"), IMAGE_TYPES, MAX_IMAGE
                )

                fingerprint = hashlib.sha256(
                    image_raw + b"|" + audio_raw
                ).hexdigest()

                if fingerprint != quote["fingerprint"]:
                    raise ValueError(
                        "Файловете са различни от тези, за които е показана цената. "
                        "Направи нова оценка."
                    )

                idempotency_key = data.get("idempotency_key", "")
                try:
                    uuid.UUID(idempotency_key)
                except (ValueError, TypeError, AttributeError):
                    raise ValueError(
                        "Липсва валиден ключ за защита от повторно таксуване."
                    )

                existing = SYNC_JOBS.get(idempotency_key)
                if existing:
                    if existing["fingerprint"] != fingerprint:
                        raise ValueError(
                            "Този ключ вече е използван с други файлове."
                        )
                    self.send_json(
                        202,
                        {
                            "provider": "sync",
                            "request_id": existing["id"],
                            "status": existing["status"],
                        },
                    )
                    return

                image_id = sync_upload(
                    image_raw, image_type, "IMAGE", "bot-image.jpg"
                )
                audio_ext = mimetypes.guess_extension(audio_type) or ".audio"
                audio_id = sync_upload(
                    audio_raw, audio_type, "AUDIO", "bot-audio" + audio_ext
                )

                result = sync_create(
                    image_id, audio_id, idempotency_key
                )

                generation_id = result.get("id")
                if not isinstance(generation_id, str) or not generation_id:
                    raise APIError(
                        "Sync Labs не върна номер на генерирането."
                    )

                SYNC_JOBS[idempotency_key] = {
                    "id": generation_id,
                    "status": result.get("status", "PENDING"),
                    "fingerprint": fingerprint,
                }

                self.send_json(
                    202,
                    {
                        "provider": "sync",
                        "request_id": generation_id,
                        "status": result.get("status", "PENDING"),
                    },
                )
                return

            if provider != "fal":
                raise ValueError("Непознат доставчик.")

            if path != "/api/lipsync":
                raise ValueError("Оценката е налична само за Sync Labs.")

            if not FAL_KEY:
                raise APIError("На сървъра не е зададен FAL_KEY.", 503)

            image_type, image_raw = decode_data_uri(
                data.get("image_data"), IMAGE_TYPES, MAX_IMAGE
            )
            audio_type, audio_raw = decode_data_uri(
                data.get("audio_data"), AUDIO_TYPES, MAX_AUDIO
            )

            result = fal_request(
                "https://queue.fal.run/" + FAL_MODEL,
                "POST",
                {
                    "image_url": data.get("image_data"),
                    "audio_url": data.get("audio_data"),
                    "enable_safety_checker": True,
                },
                timeout=180,
            )

            request_id = result.get("request_id")
            if not isinstance(request_id, str) or not re.fullmatch(
                r"[A-Za-z0-9-]{8,100}", request_id
            ):
                raise APIError("fal.ai не върна валиден номер на заявката.")

            self.send_json(
                202,
                {"provider": "fal", "request_id": request_id, "status": "IN_QUEUE"},
            )

        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
        except APIError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except Exception as exc:
            self.send_json(502, {"error": str(exc)[:900]})

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self.send_json(
                200,
                {
                    "status": "ok",
                    "fal_configured": bool(FAL_KEY),
                    "sync_configured": bool(SYNC_API_KEY),
                    "fal_model": FAL_MODEL,
                    "sync_model": "sync-3",
                    "sync_max_duration": MAX_SYNC_DURATION,
                },
            )
            return

        sync_paths = {
            "/api/lipsync/status",
            "/api/lipsync/result",
            "/api/lipsync/download",
        }

        if path in sync_paths:
            provider = (query.get("provider") or ["fal"])[0].lower()
            request_id = (query.get("id") or [""])[0]

            if not re.fullmatch(r"[A-Za-z0-9_-]{1,150}", request_id):
                self.send_json(400, {"error": "Невалиден номер на заявката."})
                return

            try:
                if provider == "sync":
                    if not SYNC_API_KEY:
                        raise APIError("Sync Labs не е конфигуриран.", 503)

                    result = sync_generation(request_id)
                    status = result.get("status", "UNKNOWN")

                    if path == "/api/lipsync/status":
                        self.send_json(
                            200,
                            {
                                "status": status,
                                "provider": "sync",
                                "error": result.get("error"),
                            },
                        )
                        return

                    if status != "COMPLETED":
                        self.send_json(
                            409,
                            {
                                "error": "Видеото още не е готово.",
                                "status": status,
                            },
                        )
                        return

                    video_url = result.get("outputUrl")
                    if not safe_video_url(video_url):
                        raise APIError(
                            "Sync Labs не върна валиден HTTPS адрес на видеото."
                        )

                    if path == "/api/lipsync/result":
                        self.send_json(
                            200,
                            {
                                "video_url": video_url,
                                "content_type": "video/mp4",
                                "provider": "sync",
                            },
                        )
                        return

                    request = urllib.request.Request(
                        video_url,
                        headers={"User-Agent": "Bot-LipSync-Studio/2.0"},
                    )
                    with urllib.request.urlopen(request, timeout=180) as remote:
                        content_type = remote.headers.get(
                            "Content-Type", "video/mp4"
                        )
                        self.send_response(200)
                        self.send_header("Content-Type", content_type)
                        self.send_header(
                            "Content-Disposition",
                            'attachment; filename="bot-lipsync.mp4"',
                        )
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()

                        while True:
                            chunk = remote.read(1024 * 1024)
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                    return

                if provider != "fal":
                    self.send_json(400, {"error": "Непознат доставчик."})
                    return

                if not FAL_KEY:
                    raise APIError("На сървъра не е зададен FAL_KEY.", 503)

                if not re.fullmatch(r"[A-Za-z0-9-]{8,100}", request_id):
                    self.send_json(400, {"error": "Невалиден номер на заявката."})
                    return

                base = (
                    "https://queue.fal.run/"
                    + FAL_MODEL
                    + "/requests/"
                    + urllib.parse.quote(request_id, safe="-")
                )

                if path == "/api/lipsync/status":
                    result = fal_request(base + "/status?logs=0")
                    self.send_json(200, result)
                    return

                result = fal_request(base)
                video_info = result.get("video") if isinstance(result, dict) else None
                video_url = (
                    video_info.get("url")
                    if isinstance(video_info, dict)
                    else None
                )

                if not isinstance(video_url, str):
                    raise APIError("fal.ai не върна адрес на видеото.")

                parsed_video = urllib.parse.urlparse(video_url)
                hostname = (parsed_video.hostname or "").lower()
                if parsed_video.scheme != "https" or not (
                    hostname == "fal.media" or hostname.endswith(".fal.media")
                ):
                    raise APIError("fal.ai върна невалиден адрес на видеото.")

                if path == "/api/lipsync/result":
                    self.send_json(
                        200,
                        {
                            "video_url": video_url,
                            "content_type": video_info.get(
                                "content_type", "video/mp4"
                            ),
                        },
                    )
                    return

                request = urllib.request.Request(
                    video_url,
                    headers={"User-Agent": "Bot-LipSync-Studio/2.0"},
                )
                with urllib.request.urlopen(request, timeout=180) as remote:
                    content_type = remote.headers.get("Content-Type", "video/mp4")
                    length = remote.headers.get("Content-Length")

                    self.send_response(200)
                    self.send_header("Content-Type", content_type)
                    self.send_header(
                        "Content-Disposition",
                        'attachment; filename="bot-lipsync.mp4"',
                    )
                    self.send_header("Cache-Control", "no-store")
                    if length:
                        self.send_header("Content-Length", length)
                    self.end_headers()

                    while True:
                        chunk = remote.read(1024 * 1024)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                return

            except APIError as exc:
                self.send_json(exc.status, {"error": str(exc)})
            except Exception as exc:
                self.send_json(502, {"error": str(exc)[:900]})
            return

        # Serve files from this app's directory only.
        rel = "index.html" if path == "/" else urllib.parse.unquote(path).lstrip("/")
        target = (ROOT / rel).resolve()

        if target != ROOT and ROOT not in target.parents:
            self.send_json(403, {"error": "Forbidden"})
            return

        if not target.is_file():
            self.send_json(404, {"error": "Файлът не е намерен."})
            return

        content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"

        try:
            raw = target.read_bytes()
            self.send_response(200)
            self.send_header(
                "Content-Type",
                content_type
                + (
                    "; charset=utf-8"
                    if content_type.startswith("text/")
                    or content_type in ("application/javascript", "application/json")
                    else ""
                ),
            )
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(raw)
        except BrokenPipeError:
            pass

    def log_message(self, fmt, *args):
        sys.stdout.write("%s - %s\n" % (self.address_string(), fmt % args))


if __name__ == "__main__":
    print(f"Бот Lip-Sync backend: http://{HOST}:{PORT}")
    print("fal.ai ключ:", "настроен" if FAL_KEY else "липсва")
    print("Sync Labs ключ:", "настроен" if SYNC_API_KEY else "липсва")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
