"""Test helper: an in-process Places API (New) and an ASGI client. Never opens a connection or a port."""
import asyncio
import contextlib
import importlib
import io
import json
import logging
import os
import sys
import threading
import urllib.error
from unittest import mock

FAKE_KEY = "FAKE-MAPS-KEY-must-not-leak"
INTERNAL_KEY = "test-internal-key"
CENTERS = {"서울": (37.5, 127.0), "부산": (35.1, 129.0), "제주": (33.4, 126.5), "적도": (0.0, 10.0)}


def http_error(status):
    """A provider rejection whose text, URL and body must never be shown."""
    return urllib.error.HTTPError(f"https://places.test/?key={FAKE_KEY}", status, "provider-detail-text", {},
                                  io.BytesIO(b"provider-body-text"))


def spots(region, count=20):
    lat, lng = CENTERS[region]
    return {"places": [{
        "id": f"{region}-{i}", "displayName": {"text": f"{region} 명소 {i}"},
        "location": {"latitude": lat, "longitude": lng + i * 0.004},
        "formattedAddress": f"{region} {i}", "rating": 4.5, "userRatingCount": 100 - i,
    } for i in range(count)]}


def meals(body, count=30):
    """The same shared shortlist for every search near a place, so requests compete for restaurants."""
    center = body["locationBias"]["circle"]["center"]
    return {"places": [{
        "id": f"meal-{i}", "displayName": {"text": f"식당 {i}"},
        "location": {"latitude": center["latitude"], "longitude": center["longitude"]},
        "rating": 4.2, "userRatingCount": 50,
    } for i in range(count)]}


def region_of(body):
    return next((name for name in CENTERS if body["textQuery"].startswith(name)), None)


def is_meal(body):
    return body.get("includedType") == "restaurant"


def normal(body):
    return meals(body) if is_meal(body) else spots(region_of(body))


class FakePlaces:
    """Stands in for urllib.request.urlopen. `reply(body)` returns a response body or an exception."""

    def __init__(self, reply=normal):
        self.reply = reply
        self.requests = []
        self._lock = threading.Lock()

    def __call__(self, request, timeout=None):
        body = json.loads(request.data)
        with self._lock:
            self.requests.append(body)
        answer = self.reply(body)
        if isinstance(answer, Exception):
            raise answer
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = (
            answer if isinstance(answer, bytes) else json.dumps(answer).encode())
        return response


@contextlib.contextmanager
def server(reply=normal, gemini_key=None):
    """Fresh `server` module over fake Places. Yields (app, fake places, output).

    There is no Gemini key by default. A test passing one must replace GenerativeModel itself.
    """
    env = {k: v for k, v in os.environ.items()
           if k not in ("GEMINI_API_KEY", "AI_ALLOW_NO_KEY", "CORS_ALLOWED_ORIGINS")}
    env.update(INTERNAL_API_KEY=INTERNAL_KEY, GOOGLE_MAPS_API_KEY=FAKE_KEY)
    if gemini_key:
        env["GEMINI_API_KEY"] = gemini_key
    places, output = FakePlaces(reply), io.StringIO()
    handler = logging.StreamHandler(output)
    previous = sys.modules.pop("server", None)
    logging.getLogger().addHandler(handler)
    try:
        with mock.patch.dict(os.environ, env, clear=True), mock.patch("dotenv.load_dotenv"), \
                mock.patch("urllib.request.urlopen", places), contextlib.redirect_stdout(output):
            yield importlib.import_module("server").app, places, output
    finally:
        logging.getLogger().removeHandler(handler)
        sys.modules.pop("server", None)
        if previous is not None:
            sys.modules["server"] = previous


def post(app, path, body):
    """One request through the HTTP boundary, including the internal key check."""
    payload, sent = json.dumps(body).encode(), []

    async def receive():
        return {"type": "http.request", "body": payload, "more_body": False}

    async def send(message):
        sent.append(message)

    asyncio.run(app({"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
                     "scheme": "http", "path": path, "raw_path": path.encode(), "query_string": b"",
                     "root_path": "", "client": ("test", 1), "server": ("test", 80),
                     "headers": [(b"content-type", b"application/json"),
                                 (b"x-internal-api-key", INTERNAL_KEY.encode())]}, receive, send))
    status = next(m["status"] for m in sent if m["type"] == "http.response.start")
    return status, json.loads(b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body"))


def generate(app, regions, days, tags=()):
    return post(app, "/generate", {"destination": regions, "days": days, "tags": list(tags)})
