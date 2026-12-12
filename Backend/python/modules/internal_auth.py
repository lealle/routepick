"""
AI 서버 보호용 ASGI 미들웨어 (R4)

- Spring 서버만 이 AI 서버를 부를 수 있게, 모든 요청에 X-Internal-Api-Key 헤더를 요구합니다.
- 키 비교는 hmac.compare_digest로 해서 응답 시간 차이로 키를 추측할 수 없게 합니다.
- 기본은 "막기"입니다. INTERNAL_API_KEY가 없으면 모든 요청을 503으로 거절합니다.
  로컬 개발에서만 AI_ALLOW_NO_KEY=true로 명시해 키 검사를 끌 수 있습니다.

FastAPI/Starlette에 의존하지 않는 순수 ASGI 코드라서, 표준 라이브러리만으로 테스트합니다.
"""
import hmac
import json
import logging
import os

HEADER = b"x-internal-api-key"
logger = logging.getLogger("internal_auth")


def _is_true(value):
    return str(value or "").strip().lower() in ("1", "true", "yes")


def load_settings(env=None):
    """환경변수에서 (키, 키 없이 허용 여부)를 읽습니다."""
    env = os.environ if env is None else env
    key = (env.get("INTERNAL_API_KEY") or "").strip()
    allow_no_key = _is_true(env.get("AI_ALLOW_NO_KEY"))
    return key, allow_no_key


def parse_origins(value):
    """CORS_ALLOWED_ORIGINS="http://a.com,http://b.com" → 목록. 없으면 빈 목록(브라우저 직접 호출 막음)."""
    return [o.strip() for o in (value or "").split(",") if o.strip() and o.strip() != "*"]


class InternalKeyMiddleware:
    def __init__(self, app, api_key="", allow_no_key=False):
        self.app = app
        self.api_key = api_key.encode() if api_key else b""
        self.allow_no_key = allow_no_key
        if not self.api_key:
            if allow_no_key:
                logger.warning("INTERNAL_API_KEY가 없고 AI_ALLOW_NO_KEY=true: 키 검사를 끕니다(로컬 개발 전용).")
            else:
                logger.error("INTERNAL_API_KEY가 없습니다: 모든 요청을 거절합니다.")

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return
        if not self.api_key:
            if self.allow_no_key:
                await self.app(scope, receive, send)
            else:
                await _reject(send, 503, "AI_SERVER_NOT_CONFIGURED")
            return
        if scope.get("method") == "OPTIONS":
            # 브라우저 사전 요청은 CORS 미들웨어가 처리하게 둡니다(본 요청은 여전히 키가 필요).
            await self.app(scope, receive, send)
            return
        provided = b""
        for name, value in scope.get("headers") or []:
            if name.lower() == HEADER:
                provided = value
                break
        if not provided or not hmac.compare_digest(provided, self.api_key):
            await _reject(send, 401, "INVALID_INTERNAL_KEY")
            return
        await self.app(scope, receive, send)


async def _reject(send, status, code):
    body = json.dumps({"code": code}).encode()
    await send({
        "type": "http.response.start",
        "status": status,
        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
    })
    await send({"type": "http.response.body", "body": body})
