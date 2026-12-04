
#!/usr/bin/env python3
"""Private backend proxy for Бот AI Lip-Sync Studio."""

import json
import mimetypes
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODEL = "fal-ai/sync-lipsync/v3/image-to-video"
FAL_KEY = os.environ.get("FAL_KEY", "").strip()

# Render requires the server to listen on 0.0.0.0
HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8080"))

MAX_BODY = 32 * 1024 * 1024


def fal_request(url, method="GET", payload=None, timeout=180):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Authorization": "Key " + FAL_KEY,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "Bot-LipSync-Studio/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            raw = response.read()
            return json.loads(raw.decode("utf-8")) if raw else {}
    except urllib.error.HTTPError as e:
        detail = e.read(4000).decode("utf-8", "replace")
        try:
            parsed = json.loads(detail)
            detail = parsed.get("detail") or parsed.get("message") or parsed.get("error") or detail
        except Exception:
            pass
        raise RuntimeError(f"fal.ai върна HTTP {e.code}: {str(detail)[:700]}")
    except urllib.error.URLError as e:
        raise RuntimeError("Няма връзка с fal.ai: " + str(e.reason))


def valid_data_uri(value, allowed, max_bytes):
    if not isinstance(value, str) or "," not in value or not value.startswith("data:"):
        raise ValueError("Липсва валиден файл.")

    header, encoded = value.split(",", 1)
    match = re.fullmatch(r"data:([^;]+);base64", header, re.I)

    if not match or match.group(1).lower() not in allowed:
        raise ValueError("Неподдържан файлов формат.")

    import base64

    if len(encoded) > (max_bytes * 4 // 3 + 16):
        raise ValueError("Файлът е твърде голям.")

    try:
        raw = base64.b64decode(encoded, validate=True)
    except Exception:
        raise ValueError("Файлът е повреден или не е валиден Base64.")

    if not raw or len(raw) > max_bytes:
        raise ValueError("Файлът е празен или твърде голям.")

    return value


class Handler(BaseHTTPRequestHandler):
    server_version = "BotLipSync/1.0"

    def send_json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        if self.path != "/api/lipsync":
            self.send_json(404, {"error": "Няма такъв API адрес."})
            return

        if not FAL_KEY:
            self.send_json(503, {"error": "На сървъра не е зададен FAL_KEY."})
            return

        try:
            size = int(self.headers.get("Content-Length", "0"))

            if size <= 0 or size > MAX_BODY:
                raise ValueError("Заявката е празна или надвишава 32 MB.")

            data = json.loads(self.rfile.read(size).decode("utf-8"))

            image = valid_data_uri(
                data.get("image_data"),
                {"image/jpeg"},
                8 * 1024 * 1024,
            )

            audio = valid_data_uri(
                data.get("audio_data"),
                {
                    "audio/mpeg",
                    "audio/mp3",
                    "audio/wav",
                    "audio/x-wav",
                    "audio/mp4",
                    "audio/aac",
                    "audio/ogg",
                    "audio/x-m4a",
                    "audio/m4a",
                },
                18 * 1024 * 1024,
            )

            result = fal_request(
                "https://queue.fal.run/" + MODEL,
                "POST",
                {
                    "image_url": image,
                    "audio_url": audio,
                    "enable_safety_checker": True,
                },
                timeout=180,
            )

            request_id = result.get("request_id")

            if not request_id:
                raise RuntimeError("fal.ai не върна request_id.")

            self.send_json(
                202,
                {"request_id": request_id, "status": "IN_QUEUE"},
            )

        except ValueError as e:
            self.send_json(400, {"error": str(e)})
        except Exception as e:
            self.send_json(502, {"error": str(e)[:900]})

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
                    "model": MODEL,
                },
            )
            return

        if path in (
            "/api/lipsync/status",
            "/api/lipsync/result",
            "/api/lipsync/download",
        ):
            if not FAL_KEY:
                self.send_json(
                    503,
                    {"error": "На сървъра не е зададен FAL_KEY."},
                )
                return

            request_id = (query.get("id") or [""])[0]

            if not re.fullmatch(r"[A-Za-z0-9-]{8,100}", request_id):
                self.send_json(400, {"error": "Невалиден номер на заявката."})
                return

            base = (
                "https://queue.fal.run/"
                + MODEL
                + "/requests/"
                + urllib.parse.quote(request_id, safe="-")
            )

            try:
                if path.endswith("/status"):
                    result = fal_request(base + "/status?logs=0")
                    self.send_json(200, result)
                    return

                result = fal_request(base)
                video = (result.get("video") or {}).get("url")

                if not video:
                    self.send_json(
                        502,
                        {"error": "fal.ai не върна адрес на видеото."},
                    )
                    return

                if path.endswith("/result"):
                    self.send_json(
                        200,
                        {
                            "video_url": video,
                            "content_type": (
                                result.get("video") or {}
                            ).get("content_type", "video/mp4"),
                        },
                    )
                    return

                req = urllib.request.Request(
                    video,
                    headers={"User-Agent": "BotLipSync-Studio/1.0"},
                )

                with urllib.request.urlopen(req, timeout=180) as remote:
                    content_type = remote.headers.get(
                        "Content-Type", "video/mp4"
                    )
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

            except Exception as e:
                self.send_json(502, {"error": str(e)[:900]})
                return

        # Serve static app files
        rel = "index.html" if path == "/" else path.lstrip("/")
        target = (ROOT / rel).resolve()

        if ROOT not in target.parents and target != ROOT:
            self.send_json(403, {"error": "Forbidden"})
            return

        if not target.is_file():
            self.send_json(404, {"error": "Файлът не е намерен."})
            return

        content_type = (
            mimetypes.guess_type(str(target))[0]
            or "application/octet-stream"
        )

        try:
            raw = target.read_bytes()
            self.send_response(200)
            self.send_header(
                "Content-Type",
                content_type
                + (
                    "; charset=utf-8"
                    if content_type.startswith("text/")
                    or content_type in (
                        "application/javascript",
                        "application/json",
                    )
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
        sys.stdout.write(
            "%s - %s\n" % (self.address_string(), fmt % args)
        )


if __name__ == "__main__":
    print(f"Бот Lip-Sync backend: http://{HOST}:{PORT}")
    print(
        "fal.ai ключ:",
        "настроен" if FAL_KEY else "ЛИПСВА — задайте FAL_KEY",
    )

    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
