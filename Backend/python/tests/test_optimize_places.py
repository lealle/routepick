"""POST /optimize 회귀 테스트: 장소 식별자·주소 보존, 외부 호출 없는 재최적화.

실행: cd Backend/python && python -B -m unittest tests.test_optimize_places -v
requirements.txt 패키지가 있는 환경에서 실제 KMeans·OR-Tools로 계산한다(없으면 skip).
Gemini와 대기 시간만 가짜로 바꾸며, .env와 실제 키는 읽지 않는다.
"""
import asyncio
import contextlib
import importlib
import importlib.metadata
import io
import json
import os
import sys
import unittest
from unittest import mock

INTERNAL_KEY = "test-internal-key"


def _missing_packages():
    missing = []
    for name in ("fastapi", "geopy", "scikit-learn", "ortools", "google-generativeai",
                 "google_search_results", "python-dotenv"):
        try:
            importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            missing.append(name)
    return missing


MISSING = _missing_packages()

# 화면에서 실제로 보내는 출처별 모양. 저장할 때는 place_id, placeId, id 순서로 Google ID를 찾는다.
SEARCHED = {"id": "ChIJ-search-1", "name": "경복궁", "formatted_address": "서울 종로구 사직로 161",
            "lat": 37.5796, "lng": 126.9770, "rating": 4.6, "reviews": 10, "photos": [{}],
            "photoUrl": "https://img.test/1", "type": "searched"}
NEARBY_FOOD = {"id": "ChIJ-food-2", "placeId": "ChIJ-food-2", "name": "국밥집", "vicinity": "부산 중구 1",
               "formatted_address": "부산 중구 1", "lat": 35.1000, "lng": 129.0300, "type": "restaurant"}
SAVED_A = {"id": 101, "place_id": "ChIJ-saved-3", "name": "해운대", "formatted_address": "부산 해운대구 우동",
           "lat": 35.1587, "lng": 129.1604, "rating": 4.5, "orderIndex": 0}
SAVED_B = {"id": 102, "place_id": "ChIJ-saved-4", "name": "성산일출봉", "formatted_address": "제주 서귀포시 성산읍",
           "lat": 33.4580, "lng": 126.9425, "rating": 4.7, "orderIndex": 1}
AI_SPOT = {"id": "ChIJ-ai-5", "name": "전주한옥마을", "region": "전주", "vicinity": "전북 전주시 완산구",
           "lat": 35.8150, "lng": 127.1530, "duration_min": 120, "best_time": "Morning"}
AI_DINING = {"id": "dining_ChIJ-ai-5_점심", "place_id": "ChIJ-dining-6", "name": "비빔밥집", "region": "전주",
             "vicinity": "전북 전주시 전동", "lat": 35.8160, "lng": 127.1500, "type": "restaurant",
             "duration_min": 60, "best_time": "Lunch"}
MIXED = [SEARCHED, NEARBY_FOOD, SAVED_A, SAVED_B, AI_SPOT, AI_DINING]

# 이름: (응답에 그대로 있어야 할 id, 저장 요청에 쓰일 Google ID, 저장 요청에 쓰일 주소)
EXPECTED = {
    "경복궁": ("ChIJ-search-1", "ChIJ-search-1", "서울 종로구 사직로 161"),
    "국밥집": ("ChIJ-food-2", "ChIJ-food-2", "부산 중구 1"),
    "해운대": (101, "ChIJ-saved-3", "부산 해운대구 우동"),
    "성산일출봉": (102, "ChIJ-saved-4", "제주 서귀포시 성산읍"),
    "전주한옥마을": ("ChIJ-ai-5", "ChIJ-ai-5", "전북 전주시 완산구"),
    "비빔밥집": ("dining_ChIJ-ai-5_점심", "ChIJ-dining-6", "전북 전주시 전동"),
}


def _saved_identity(place):
    """프론트 createPayload가 저장 요청을 만들 때 쓰는 우선순위."""
    return (place["id"],
            place.get("place_id") or place.get("placeId") or place["id"],
            place.get("formatted_address") or place.get("vicinity") or place.get("address"))


class FakeGemini:
    calls = 0

    def __init__(self, *_args, **_kwargs):
        pass

    def generate_content(self, _prompt):
        type(self).calls += 1
        return mock.Mock(text=json.dumps(
            {name: {"duration": 45, "best_time": "Night"} for name in EXPECTED}))


@contextlib.contextmanager
def running_server(gemini_key):
    """가짜 Gemini 키(또는 키 없음)로 server 모듈을 새로 불러온다."""
    env = {k: v for k, v in os.environ.items()
           if k not in ("GEMINI_API_KEY", "SERPAPI_KEY", "GOOGLE_MAPS_API_KEY", "AI_ALLOW_NO_KEY",
                        "CORS_ALLOWED_ORIGINS")}
    env["INTERNAL_API_KEY"] = INTERNAL_KEY
    if gemini_key:
        env["GEMINI_API_KEY"] = gemini_key
    FakeGemini.calls = 0
    previous = sys.modules.pop("server", None)
    try:
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch("dotenv.load_dotenv"), \
                mock.patch("google.generativeai.configure"), \
                mock.patch("google.generativeai.GenerativeModel", FakeGemini), \
                mock.patch("time.sleep") as sleep, \
                contextlib.redirect_stdout(io.StringIO()):
            yield importlib.import_module("server").app, sleep
    finally:
        sys.modules.pop("server", None)
        if previous is not None:
            sys.modules["server"] = previous


def post(app, path, body):
    """HTTP 경계(인증 미들웨어 포함)에서 요청한다."""
    payload = json.dumps(body).encode()
    sent = []

    async def receive():
        return {"type": "http.request", "body": payload, "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
             "scheme": "http", "path": path, "raw_path": path.encode(), "query_string": b"",
             "root_path": "", "client": ("test", 1), "server": ("test", 80),
             "headers": [(b"content-type", b"application/json"),
                         (b"x-internal-api-key", INTERNAL_KEY.encode())]}
    asyncio.run(app(scope, receive, send))
    status = next(m["status"] for m in sent if m["type"] == "http.response.start")
    return status, json.loads(b"".join(m.get("body", b"") for m in sent
                                       if m["type"] == "http.response.body"))


@unittest.skipIf(MISSING, f"requirements.txt 패키지 없음: {', '.join(MISSING)}")
class OptimizeTest(unittest.TestCase):
    def optimize(self, places, days, gemini_key="fake-gemini-key"):
        with running_server(gemini_key) as (app, sleep):
            status, body = post(app, "/optimize", {"places": places, "days": days})
            return status, body, FakeGemini.calls, sleep.call_count

    def test_mixed_sources_keep_count_ids_and_addresses(self):
        status, body, _, _ = self.optimize(MIXED, 5)
        self.assertEqual(status, 200)
        days = body["optimized_places"]
        self.assertEqual(len(days), 5)
        places = [p for day in days for p in day]
        self.assertEqual(len(places), 6)
        self.assertEqual({p["name"]: _saved_identity(p) for p in places}, EXPECTED)

    def test_provider_keys_stay_under_their_original_names(self):
        _, body, _, _ = self.optimize(MIXED, 5)
        after = {p["name"]: p for day in body["optimized_places"] for p in day}
        for before in MIXED:
            for key in ("id", "place_id", "placeId", "formatted_address"):
                with self.subTest(place=before["name"], key=key):
                    self.assertEqual(after[before["name"]].get(key), before.get(key))

    def test_reoptimizing_the_result_keeps_identity(self):
        _, first, _, _ = self.optimize(MIXED, 5)
        again = [p for day in first["optimized_places"] for p in day]
        _, second, _, _ = self.optimize(again, 2)
        places = [p for day in second["optimized_places"] for p in day]
        self.assertEqual(len(places), 6)
        self.assertEqual({p["name"]: _saved_identity(p) for p in places}, EXPECTED)

    def test_makes_no_gemini_call_and_no_fixed_wait(self):
        status, _, gemini_calls, sleeps = self.optimize(MIXED, 5)
        self.assertEqual((status, gemini_calls, sleeps), (200, 0, 0))

    def test_same_result_with_and_without_gemini_key(self):
        self.assertEqual(self.optimize(MIXED, 2)[1], self.optimize(MIXED, 2, gemini_key=None)[1])

    def test_required_fields_and_given_stay_time_remain(self):
        _, body, _, _ = self.optimize(MIXED, 2)
        after = {p["name"]: p for day in body["optimized_places"] for p in day}
        required = {"id", "name", "lat", "lng", "type", "region", "rating", "reviews", "vicinity",
                    "photoUrl", "duration_min", "best_time", "day", "visit_order", "dist_from_prev_km"}
        for place in after.values():
            self.assertLessEqual(required, place.keys())
        self.assertEqual((after["비빔밥집"]["duration_min"], after["비빔밥집"]["best_time"]), (60, "Lunch"))
        self.assertEqual((after["경복궁"]["duration_min"], after["경복궁"]["best_time"]), (90, "Anytime"))

    def test_photo_reference_and_credit_survive_without_other_photo_data(self):
        author = {"displayName": "사진가", "uri": "https://maps.test/contrib/1"}
        photos = {
            "경복궁": {"photos": [{"authorAttributions": [dict(author, photoURI="https://img.test/face")]}, {}]},
            "해운대": {"photoReferences": ["places/a/photos/b"], "html_attributions": ["<a>사진가</a>"]},
            "비빔밥집": {"photo_reference": "places/c/photos/d"},
        }
        _, body, _, _ = self.optimize([{**p, **photos.get(p["name"], {})} for p in MIXED], 5)
        after = {p["name"]: p for day in body["optimized_places"] for p in day}
        keys = ("photos", "photoReferences", "html_attributions", "photo_reference")
        kept = {name: {k: p[k] for k in keys if k in p} for name, p in after.items()}
        expected = {**photos, "경복궁": {"photos": [{"authorAttributions": [author]}]}}
        self.assertEqual(kept, {name: expected.get(name, {}) for name in EXPECTED})
        self.assertEqual(after["경복궁"]["photoUrl"], "https://img.test/1")

    def test_place_without_coordinates_is_an_error_not_a_loss(self):
        for broken in ({"lat": None}, {"lng": None}, {"lat": None, "lng": None}):
            with self.subTest(broken):
                status, body, _, _ = self.optimize([*MIXED[1:], {**SEARCHED, **broken}], 5)
                self.assertEqual((status, body), (422, {"detail": "PLACE_COORDINATES_REQUIRED"}))

    def test_unsolved_route_is_an_error_not_a_loss(self):
        with mock.patch("ortools.constraint_solver.pywrapcp.RoutingModel.SolveWithParameters",
                        return_value=None):
            status, body, _, _ = self.optimize(MIXED, 2)
        self.assertEqual((status, body), (500, {"detail": "OPTIMIZATION_FAILED"}))

    def test_zero_coordinates_are_valid(self):
        zeros = [{"id": "a", "name": "a", "lat": 0, "lng": 10.0}, {"id": "b", "name": "b", "lat": 51.5, "lng": 0.0}]
        status, body, _, _ = self.optimize(zeros, 1)
        self.assertEqual(status, 200)
        self.assertCountEqual([(p["id"], p["lat"], p["lng"]) for day in body["optimized_places"] for p in day],
                              [("a", 0, 10.0), ("b", 51.5, 0.0)])

    def test_empty_places_response_is_unchanged(self):
        self.assertEqual(self.optimize([], 5)[:2], (200, {"error": "No place data received"}))

    def test_process_still_enriches_with_gemini(self):
        """main_api와 AI 생성이 쓰는 process()는 계속 Gemini 보강을 한다."""
        with running_server(None) as (_, sleep):
            from modules.enricher import PlaceProcessor
            places = PlaceProcessor("fake-gemini-key").process(MIXED)
            self.assertEqual((FakeGemini.calls, sleep.call_count), (1, 1))
        self.assertEqual({(p["duration_min"], p["best_time"]) for p in places}, {(45, "Night")})


if __name__ == "__main__":
    unittest.main()
