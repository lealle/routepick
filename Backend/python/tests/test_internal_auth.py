"""표준 라이브러리만으로 실행: cd Backend/python && python3 -m unittest discover -s tests -v"""
import asyncio
import unittest

from modules.internal_auth import InternalKeyMiddleware, load_settings, parse_origins


async def _ok_app(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"ok"})


def call(middleware, headers=None, method="POST", scope_type="http"):
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {"type": scope_type, "method": method, "path": "/generate", "headers": headers or []}
    asyncio.run(middleware(scope, receive, send))
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], body


class InternalKeyMiddlewareTest(unittest.TestCase):

    def test_correct_key_passes(self):
        mw = InternalKeyMiddleware(_ok_app, api_key="s3cret-key")
        self.assertEqual(call(mw, [(b"x-internal-api-key", b"s3cret-key")])[0], 200)

    def test_header_name_is_case_insensitive(self):
        mw = InternalKeyMiddleware(_ok_app, api_key="s3cret-key")
        self.assertEqual(call(mw, [(b"X-Internal-Api-Key", b"s3cret-key")])[0], 200)

    def test_missing_or_wrong_key_is_401(self):
        mw = InternalKeyMiddleware(_ok_app, api_key="s3cret-key")
        status, body = call(mw)
        self.assertEqual(status, 401)
        self.assertIn(b"INVALID_INTERNAL_KEY", body)
        self.assertEqual(call(mw, [(b"x-internal-api-key", b"s3cret-kex")])[0], 401)
        self.assertEqual(call(mw, [(b"x-internal-api-key", b"")])[0], 401)

    def test_rejected_request_body_is_never_read(self):
        """이 서버에는 본문 크기 제한이 없다. 키를 가진 Spring이 1MiB까지만 받아 넘긴다."""
        async def receive():
            raise AssertionError("read the body")

        for key in ("s3cret-key", ""):
            sent = []

            async def send(message):
                sent.append(message)

            scope = {"type": "http", "method": "POST", "path": "/generate", "headers": [(b"content-length", b"31457280")]}
            asyncio.run(InternalKeyMiddleware(_ok_app, api_key=key)(scope, receive, send))
            self.assertIn(sent[0]["status"], (401, 503))

    def test_no_key_configured_fails_closed(self):
        mw = InternalKeyMiddleware(_ok_app, api_key="")
        status, body = call(mw, [(b"x-internal-api-key", b"anything")])
        self.assertEqual(status, 503)
        self.assertIn(b"AI_SERVER_NOT_CONFIGURED", body)

    def test_allow_no_key_only_when_explicit(self):
        mw = InternalKeyMiddleware(_ok_app, api_key="", allow_no_key=True)
        self.assertEqual(call(mw)[0], 200)

    def test_preflight_is_left_to_cors(self):
        mw = InternalKeyMiddleware(_ok_app, api_key="s3cret-key")
        self.assertEqual(call(mw, method="OPTIONS")[0], 200)

    def test_non_http_scope_passes_through(self):
        events = []

        async def lifespan_app(scope, receive, send):
            events.append(scope["type"])

        mw = InternalKeyMiddleware(lifespan_app, api_key="s3cret-key")
        asyncio.run(mw({"type": "lifespan"}, None, None))
        self.assertEqual(events, ["lifespan"])


class SettingsTest(unittest.TestCase):

    def test_load_settings(self):
        self.assertEqual(load_settings({}), ("", False))
        self.assertEqual(load_settings({"INTERNAL_API_KEY": " k ", "AI_ALLOW_NO_KEY": "TRUE"}), ("k", True))
        self.assertEqual(load_settings({"AI_ALLOW_NO_KEY": "no"}), ("", False))

    def test_parse_origins_drops_wildcard(self):
        self.assertEqual(parse_origins(None), [])
        self.assertEqual(parse_origins("*"), [])
        self.assertEqual(parse_origins("http://localhost:5173, *, https://a.com"),
                         ["http://localhost:5173", "https://a.com"])


if __name__ == "__main__":
    unittest.main()
