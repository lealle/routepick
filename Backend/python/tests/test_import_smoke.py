"""requirements.txt 만으로 AI 서버 진입 모듈이 import 되는지 확인하는 스모크 테스트.

실행: cd Backend/python && python -m pytest -q   (또는 python -m unittest discover -s tests -v)

- 외부 API 키를 빈 값으로 덮어써서 import 시점에 Gemini 설정·외부 호출이 일어나지 않게 합니다.
  (빈 값이라도 환경변수가 이미 있으면 load_dotenv()가 .env 값으로 덮어쓰지 않습니다.)
- server.py 는 import 시점에 이모지를 print 합니다. cp949 콘솔(한국어 Windows)에서 unittest 로 직접 돌려도
  깨지지 않도록 출력은 StringIO 로 받습니다.
- check_model.py 는 import 시점에 Gemini 모델 목록을 실제로 조회하므로 여기서 import 하지 않습니다.
"""
import contextlib
import importlib
import io
import os
import sys
import unittest
from unittest import mock

_BLANK_KEYS = {
    "GEMINI_API_KEY": "",
    "SERPAPI_KEY": "",
    "GOOGLE_MAPS_API_KEY": "",
    "INTERNAL_API_KEY": "",
    "AI_ALLOW_NO_KEY": "",
    "CORS_ALLOWED_ORIGINS": "",
}


class ImportSmokeTest(unittest.TestCase):

    def _fresh_import(self, name):
        sys.modules.pop(name, None)
        with mock.patch.dict(os.environ, _BLANK_KEYS), contextlib.redirect_stdout(io.StringIO()):
            return importlib.import_module(name)

    def test_server_module_imports_and_exposes_fastapi_app(self):
        from fastapi import FastAPI

        server = self._fresh_import("server")

        self.assertIsInstance(server.app, FastAPI)

    def test_main_api_module_imports_and_exposes_fastapi_app(self):
        from fastapi import FastAPI

        main_api = self._fresh_import("main_api")

        self.assertIsInstance(main_api.app, FastAPI)


if __name__ == "__main__":
    unittest.main()
