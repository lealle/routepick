"""SerpApi 없이 Places API (New) 만으로 /generate 후보 수집과 /nearby 가 동작하는지 확인한다.

외부 호출은 urllib.request.urlopen 을 mock 으로 바꿔 막는다(실제 Google 호출 없음).
요청 횟수는 모두 이 mock 의 호출 횟수로 잰다.
"""
import contextlib
import importlib
import importlib.util
import io
import json
import logging
import os
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from modules import generator as generator_module
from modules.enricher import PlaceProcessor
from modules.generator import CourseGenerator
from modules.generator_v2 import CourseGeneratorV2
from modules.places_v1 import PlacesClient, PlacesSearchError
from modules.recommender import PlaceRecommender

FAKE_KEY = "FAKE-MAPS-KEY-must-not-leak"
SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"


def _place(i, **extra):
    item = {
        "id": f"p{i}",
        "displayName": {"text": f"장소{i}"},
        "location": {"latitude": 37.5 + i * 0.001, "longitude": 127.0 + i * 0.001},
        "formattedAddress": f"서울 {i}",
        "rating": 4.0 + (i % 10) / 10,
        "userRatingCount": 10 + i,
        "photos": [{"name": f"places/p{i}/photos/ph{i}"}],
    }
    item.update(extra)
    return item


def _page(ids, token=None):
    body = {"places": [_place(i) for i in ids]}
    if token:
        body["nextPageToken"] = token
    return body


class _FakeHttp:
    """urlopen 대역. 요청을 기록하고 미리 정한 응답(또는 예외)을 차례로 돌려준다."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []

    def __call__(self, request, timeout=None):
        self.requests.append(request)
        item = self.responses.pop(0) if self.responses else {"places": []}
        if isinstance(item, Exception):
            raise item
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps(item).encode()
        return response

    def bodies(self):
        return [json.loads(r.data) for r in self.requests]


def _quiet(fn, *args, **kwargs):
    """결과와 출력(print 와 logging 모두)을 돌려준다."""
    out = io.StringIO()
    handler = logging.StreamHandler(out)
    logging.getLogger().addHandler(handler)
    try:
        with contextlib.redirect_stdout(out):
            return fn(*args, **kwargs), out.getvalue()
    finally:
        logging.getLogger().removeHandler(handler)


class TextSearchPagingTest(unittest.TestCase):

    def test_follows_next_page_token_and_stops_at_60(self):
        http = _FakeHttp(_page(range(0, 20), "t1"), _page(range(20, 40), "t2"),
                         _page(range(40, 60), "t3"), _page(range(60, 80), "t4"))
        client = PlacesClient(FAKE_KEY)
        with mock.patch("urllib.request.urlopen", http):
            found = [p for page in client.iter_text_search("서울 관광지", limit=500) for p in page]
        self.assertEqual(len(http.requests), 3)
        self.assertEqual(len(found), 60)
        bodies = http.bodies()
        self.assertNotIn("pageToken", bodies[0])
        self.assertEqual([b.get("pageToken") for b in bodies[1:]], ["t1", "t2"])
        # 페이지 토큰 외의 요청 값은 그대로여야 한다(Text Search (New) 규칙).
        for body in bodies[1:]:
            self.assertEqual({k: v for k, v in body.items() if k != "pageToken"}, bodies[0])
        for request in http.requests:
            self.assertEqual(request.full_url, SEARCH_URL)
            self.assertEqual(request.get_method(), "POST")
            mask = request.get_header("X-goog-fieldmask")
            self.assertNotIn("*", mask)
            self.assertIn("nextPageToken", mask.split(","))
            self.assertNotIn(FAKE_KEY, request.full_url)

    def test_stops_requesting_when_caller_has_enough(self):
        http = _FakeHttp(_page(range(0, 20), "t1"), _page(range(20, 40), "t2"))
        client = PlacesClient(FAKE_KEY)
        with mock.patch("urllib.request.urlopen", http):
            pages = client.iter_text_search("q", limit=60)
            first = next(pages)
            pages.close()
        self.assertEqual(len(first), 20)
        self.assertEqual(len(http.requests), 1)

    def test_stops_without_next_page_token(self):
        http = _FakeHttp(_page(range(0, 5)))
        client = PlacesClient(FAKE_KEY)
        with mock.patch("urllib.request.urlopen", http):
            found = [p for page in client.iter_text_search("q", limit=60) for p in page]
        self.assertEqual(len(found), 5)
        self.assertEqual(len(http.requests), 1)


class GenerateCandidateTest(unittest.TestCase):

    def setUp(self):
        self.gen = CourseGenerator(None, FAKE_KEY)

    def test_collects_candidates_without_serpapi(self):
        page1 = _page(range(0, 20), "t1")
        page1["places"].append(_place(3))                       # 중복
        page1["places"].append({"id": "noloc", "displayName": {"text": "x"}})  # 좌표 없음
        http = _FakeHttp(page1, _page(range(20, 40), "t2"))
        with mock.patch("urllib.request.urlopen", http):
            pool, logs = _quiet(self.gen._search_places_by_regions, ["서울"], 30)

        self.assertEqual(len(http.requests), 2, "30개를 채우면 3페이지를 부르지 않는다")
        self.assertEqual(len(pool), 30)
        self.assertEqual(len({p["id"] for p in pool}), 30)
        self.assertNotIn("noloc", [p["id"] for p in pool])
        self.assertEqual(http.bodies()[0]["textQuery"], "서울 관광지")
        first = pool[0]
        self.assertEqual(set(first), {
            "id", "name", "region", "lat", "lng", "rating", "reviews", "type", "vicinity",
            "photoUrl", "photo_reference", "duration_min", "best_time"})
        self.assertEqual(first["id"], "p0")
        self.assertEqual(first["name"], "장소0")
        self.assertEqual(first["region"], "서울")
        self.assertIsInstance(first["lat"], float)
        self.assertIsInstance(first["reviews"], int)
        self.assertEqual(first["type"], "tourist_spot")
        self.assertEqual(first["vicinity"], "서울 0")
        self.assertEqual(first["photo_reference"], "places/p0/photos/ph0")
        self.assertFalse(first["photoUrl"])
        self.assertNotIn(FAKE_KEY, repr(pool))
        self.assertNotIn(FAKE_KEY, logs)

    def test_search_is_capped_at_60_results(self):
        http = _FakeHttp(*[_page(range(i * 20, i * 20 + 20), f"t{i}") for i in range(5)])
        with mock.patch("urllib.request.urlopen", http):
            pool, _ = _quiet(self.gen._search_places_by_regions, ["서울"], 200)
        self.assertEqual(len(http.requests), 3)
        self.assertEqual(len(pool), 60)

    def _failure_of(self, regions, limit):
        with self.assertRaises(PlacesSearchError) as raised:
            self.gen._search_places_by_regions(regions, limit)
        return raised.exception

    def test_error_logs_type_only_and_next_request_searches_again(self):
        secret_message = f"boom key={FAKE_KEY}"
        http = _FakeHttp(urllib.error.URLError(secret_message), _page(range(0, 3)))
        with mock.patch("urllib.request.urlopen", http):
            # 결과 없음([])과 구분되도록 예외를 던진다. 예외에도 원문은 없어야 한다.
            failed, logs = _quiet(self._failure_of, ["서울"], 10)
            again, _ = _quiet(self.gen._search_places_by_regions, ["서울"], 10)
        self.assertEqual((str(failed), failed.__cause__, failed.__suppress_context__),
                         ("PLACES_SEARCH_FAILED", None, True))
        self.assertIn("URLError", logs)
        self.assertNotIn(FAKE_KEY, logs)
        self.assertNotIn("boom", logs)
        self.assertEqual(len(http.requests), 2, "다음 요청은 다시 검색한다")
        self.assertEqual(len(again), 3)

    def test_error_on_later_page_next_request_searches_again(self):
        http = _FakeHttp(_page(range(0, 20), "t1"), ValueError("bad json"), _page(range(0, 20)))
        with mock.patch("urllib.request.urlopen", http):
            partial, logs = _quiet(self.gen._search_places_by_regions, ["서울"], 30)
            _quiet(self.gen._search_places_by_regions, ["서울"], 30)
        self.assertEqual(len(partial), 20)
        self.assertIn("ValueError", logs)
        self.assertEqual(len(http.requests), 3)

    def test_places_content_is_not_kept_between_requests(self):
        # Places 정책상 이름·평점·주소를 요청 사이에 캐시하지 않는다.
        self.assertFalse(hasattr(generator_module, "_RAM_CACHE"))
        http = _FakeHttp({}, _page(range(0, 3)))
        with mock.patch("urllib.request.urlopen", http):
            first, _ = _quiet(self.gen._search_places_by_regions, ["서울"], 10)
            second, _ = _quiet(self.gen._search_places_by_regions, ["서울"], 10)
        self.assertEqual(first, [])
        self.assertEqual(len(second), 3)
        self.assertEqual(len(http.requests), 2)

    def test_same_region_twice_in_one_request_searches_once(self):
        gen = _quiet(CourseGeneratorV2, None, FAKE_KEY)[0]
        gen.processor = mock.Mock()
        gen.recommender.gmaps = None  # 식사 검색은 이 테스트 범위 밖
        http = _FakeHttp(_page(range(0, 20)))
        with mock.patch("urllib.request.urlopen", http):
            result, _ = _quiet(gen.generate_full_course, ["서울", "서울"], 2, [])
        self.assertEqual(len(http.requests), 1)
        self.assertTrue(result["optimized_places"])

    def test_without_maps_key_returns_empty_without_request(self):
        gen = CourseGenerator(None, None)
        http = _FakeHttp(_page(range(0, 3)))
        with mock.patch("urllib.request.urlopen", http):
            pool, _ = _quiet(gen._search_places_by_regions, ["서울"], 10)
        self.assertEqual(pool, [])
        self.assertEqual(http.requests, [])


class NearbyDiningTest(unittest.TestCase):

    def _itinerary(self):
        return {"Day 1": {"places": [
            {"id": "a", "name": "경복궁", "lat": 37.58, "lng": 126.97},
            {"id": "b", "name": "북촌", "lat": 37.582, "lng": 126.98},
            {"id": "c", "name": "인사동", "lat": 37.574, "lng": 126.985},
        ]}}

    def _restaurants(self):
        return {"places": [
            _place(1, rating=4.9, userRatingCount=3),      # 리뷰 5개 미만 → 제외
            _place(2, rating=4.5, userRatingCount=40),
            _place(3, rating=4.7, userRatingCount=12,
                   nationalPhoneNumber="02-123-4567", websiteUri="https://example.com",
                   regularOpeningHours={"weekdayDescriptions": ["월요일: 11:00~21:00"]},
                   primaryTypeDisplayName={"text": "한식당"}),
            _place(4, rating=4.7, userRatingCount=8),
        ]}

    def test_recommends_from_places_without_serpapi(self):
        http = _FakeHttp(self._restaurants(), self._restaurants())
        recommender = _quiet(PlaceRecommender, FAKE_KEY)[0]
        with mock.patch("urllib.request.urlopen", http):
            result, logs = _quiet(recommender.get_dining_recommendations, self._itinerary())

        self.assertEqual(len(http.requests), 2, "점심·저녁 각 1회 검색, 상세 조회 없음")
        self.assertEqual([r["meal_type"] for r in result], ["점심 추천", "저녁 추천"])
        pick = result[0]
        self.assertEqual(pick["place_id"], "p3", "평점, 리뷰 수 순으로 고른다")
        self.assertEqual(set(pick), {
            "place_id", "name", "category", "meal_type", "vicinity", "rating", "reviews",
            "formatted_phone_number", "website", "opening_hours", "lat", "lng", "photoUrl",
            "photo_reference", "detail_photos"})
        self.assertEqual(pick["name"], "장소3")
        self.assertEqual(pick["category"], "한식당")
        self.assertEqual(pick["reviews"], 12)
        self.assertEqual(pick["formatted_phone_number"], "02-123-4567")
        self.assertEqual(pick["website"], "https://example.com")
        self.assertEqual(pick["opening_hours"], ["월요일: 11:00~21:00"])
        self.assertIsInstance(pick["lat"], float)
        self.assertEqual(pick["photo_reference"], "places/p3/photos/ph3")
        self.assertIsInstance(pick["detail_photos"], list)
        self.assertNotIn(FAKE_KEY, repr(result))
        self.assertNotIn(FAKE_KEY, logs)

        body = http.bodies()[0]
        self.assertEqual(body["includedType"], "restaurant")
        self.assertEqual(body["textQuery"], "북촌 근처 맛집")
        self.assertIn("circle", body["locationBias"])
        mask = http.requests[0].get_header("X-goog-fieldmask").split(",")
        self.assertNotIn("*", ",".join(mask))
        self.assertIn("places.regularOpeningHours.weekdayDescriptions", mask)

    def test_defaults_when_optional_fields_missing(self):
        http = _FakeHttp({"places": [_place(2, userRatingCount=40)]})
        recommender = _quiet(PlaceRecommender, FAKE_KEY)[0]
        itinerary = {"Day 1": {"places": [{"id": "a", "name": "경복궁", "lat": 37.58, "lng": 126.97}]}}
        with mock.patch("urllib.request.urlopen", http):
            result, _ = _quiet(recommender.get_dining_recommendations, itinerary)
        self.assertEqual(result[0]["category"], "음식점")
        self.assertEqual(result[0]["opening_hours"], [])
        self.assertIsNone(result[0]["formatted_phone_number"])

    def test_search_error_logs_type_only(self):
        http = _FakeHttp(urllib.error.URLError(f"key={FAKE_KEY}"), self._restaurants())
        recommender = _quiet(PlaceRecommender, FAKE_KEY)[0]
        with mock.patch("urllib.request.urlopen", http):
            result, logs = _quiet(recommender.get_dining_recommendations, self._itinerary())
        self.assertEqual([r["meal_type"] for r in result], ["저녁 추천"])
        self.assertIn("URLError", logs)
        self.assertNotIn(FAKE_KEY, logs)

    def test_without_maps_key_returns_empty(self):
        recommender = _quiet(PlaceRecommender, None)[0]
        self.assertEqual(recommender.get_dining_recommendations(self._itinerary()), [])


_ENV = {"GEMINI_API_KEY": "", "GOOGLE_MAPS_API_KEY": FAKE_KEY, "INTERNAL_API_KEY": "",
        "AI_ALLOW_NO_KEY": "true", "CORS_ALLOWED_ORIGINS": ""}


class ServerWithoutSerpApiTest(unittest.TestCase):
    """SERPAPI_KEY 가 없어도 server 의 /generate, /nearby 가 결과를 낸다."""

    def setUp(self):
        env = dict(_ENV)
        patcher = mock.patch.dict(os.environ, env)
        patcher.start()
        self.addCleanup(patcher.stop)
        os.environ.pop("SERPAPI_KEY", None)
        sys.modules.pop("server", None)
        with mock.patch("dotenv.load_dotenv"):
            self.server, self.logs = _quiet(importlib.import_module, "server")
        self.addCleanup(sys.modules.pop, "server", None)

    def test_startup_log_does_not_mention_serpapi(self):
        self.assertNotIn("SERPAPI", self.logs)
        self.assertNotIn(FAKE_KEY, self.logs)

    def test_generate_returns_places(self):
        http = _FakeHttp(_page(range(0, 20), "t1"))
        request = self.server.TripRequest(destination="서울", days=1, tags=[])
        self.server.generator.processor = mock.Mock()
        with mock.patch("urllib.request.urlopen", http):
            result, logs = _quiet(self.server.generate_course, request)
        days = result["optimized_places"]
        self.assertEqual(len(days), 1)
        spots = [p for p in days[0] if p["type"] == "tourist_spot"]
        self.assertEqual(len(spots), 5)
        self.assertTrue(all(p.get("photo_reference") for p in spots))
        self.assertNotIn(FAKE_KEY, repr(result))
        self.assertNotIn(FAKE_KEY, logs)

    def test_nearby_returns_recommendations(self):
        restaurants = {"places": [_place(7, userRatingCount=30)]}
        http = _FakeHttp(restaurants, restaurants)
        places = [[{"id": "a", "name": "경복궁", "lat": 37.58, "lng": 126.97},
                   {"id": "b", "name": "북촌", "lat": 37.582, "lng": 126.98}]]
        with mock.patch("urllib.request.urlopen", http):
            result, logs = _quiet(self.server.nearby, {"places": places})
        recs = result["recommendations"]
        self.assertEqual(len(recs), 2)
        self.assertEqual(recs[0]["photo_reference"], "places/p7/photos/ph7")
        self.assertIn("photoUrl", recs[0])
        self.assertNotIn(FAKE_KEY, repr(result))
        self.assertNotIn(FAKE_KEY, logs)


class PhotoCreditTest(unittest.TestCase):
    """사진 작성자(이름·링크)가 그 사진 이름과 함께 응답까지 전달된다. 작성자가 없으면 아무것도 붙이지 않는다."""

    AUTHOR = {"displayName": "사진가", "uri": "//maps.google.com/maps/contrib/1"}
    CREDIT = [{"authorAttributions": [AUTHOR]}]

    def _photos(self, i):
        # 이름 없는 사진은 화면에 그리지 않으므로 그 작성자를 첫 사진에 붙이면 안 된다.
        return [
            {"authorAttributions": [{"displayName": "다른 사람"}]},
            {"name": f"places/p{i}/photos/ph{i}",
             "authorAttributions": [dict(self.AUTHOR, photoUri="https://img.test/face")]},
            {"name": f"places/p{i}/photos/second", "authorAttributions": [{"displayName": "둘째 사진가"}]},
        ]

    def test_generated_spot_keeps_credit_of_its_photo(self):
        http = _FakeHttp({"places": [_place(0, photos=self._photos(0)), _place(1)]})
        with mock.patch("urllib.request.urlopen", http):
            pool, _ = _quiet(CourseGenerator(None, FAKE_KEY)._search_places_by_regions, ["서울"], 2)
        self.assertEqual(pool[0]["photo_reference"], "places/p0/photos/ph0")
        self.assertEqual(pool[0]["photos"], self.CREDIT)
        self.assertNotIn("photos", pool[1])
        structured = PlaceProcessor(None).structure(pool)
        self.assertEqual(structured[0]["photos"], self.CREDIT)
        self.assertNotIn("photos", structured[1])

    def test_nearby_recommendation_keeps_credit_of_its_photo(self):
        http = _FakeHttp({"places": [_place(3, photos=self._photos(3))]})
        recommender = _quiet(PlaceRecommender, FAKE_KEY)[0]
        itinerary = {"Day 1": {"places": [{"id": "a", "name": "경복궁", "lat": 37.58, "lng": 126.97}]}}
        with mock.patch("urllib.request.urlopen", http):
            result, _ = _quiet(recommender.get_dining_recommendations, itinerary)
        self.assertEqual(result[0]["photo_reference"], "places/p3/photos/ph3")
        self.assertEqual(result[0]["photos"], self.CREDIT)

    def test_generated_meal_keeps_credit_of_its_photo(self):
        http = _FakeHttp({"places": [_place(5, photos=self._photos(5)), _place(6)]})
        with mock.patch("urllib.request.urlopen", http):
            found = PlacesClient(FAKE_KEY).search_restaurants(query="점심", location=(37.5, 127.0), radius=500)
        origin = {"id": "spot"}
        credited, plain = (CourseGeneratorV2._format_restaurant(None, r, origin, "점심") for r in found["results"])
        self.assertEqual(credited["photo_reference"], "places/p5/photos/ph5")
        self.assertEqual(credited["photos"], self.CREDIT)
        self.assertNotIn("photos", plain)

    def test_source_link_is_kept_even_without_author(self):
        photo = {"name": "places/p3/photos/ph3", "googleMapsUri": "https://maps.test/photo", "flagContentUri": "x"}
        http = _FakeHttp({"places": [_place(3, photos=[photo])]})
        with mock.patch("urllib.request.urlopen", http):
            pool, _ = _quiet(CourseGenerator(None, FAKE_KEY)._search_places_by_regions, ["서울"], 1)
        expected = [{"authorAttributions": [], "googleMapsUri": "https://maps.test/photo"}]
        self.assertEqual(pool[0]["photos"], expected)
        self.assertEqual(PlaceProcessor(None).structure(pool)[0]["photos"], expected)


class ProvidersCheckTest(unittest.TestCase):
    """dev/providers.py check 는 SERPAPI_KEY 를 요구하지 않는다(docker 는 mock)."""

    def _load(self):
        root = Path(__file__).resolve().parents[3]
        spec = importlib.util.spec_from_file_location("dev_providers", root / "dev" / "providers.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_check_passes_without_serpapi_key(self):
        providers = self._load()
        env = {"GEMINI_API_KEY": "g", "GOOGLE_MAPS_API_KEY": "server",
               "VITE_GOOGLE_MAPS_API_KEY": "browser"}
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch.object(sys, "argv", ["providers.py", "check"]), \
                mock.patch.object(providers.subprocess, "call", return_value=0) as call:
            code, out = _quiet(providers.main)
        self.assertEqual(code, 0, out)
        self.assertNotIn("SERPAPI_KEY", out)
        self.assertEqual(call.call_count, 1)
        self.assertIn("config", call.call_args.args[0])
        self.assertNotIn("SERPAPI_KEY", providers.KEYS)


if __name__ == "__main__":
    unittest.main()
