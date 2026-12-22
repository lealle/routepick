"""CourseGeneratorV2 식사(점심·저녁) 삽입 회귀 테스트.

표준 라이브러리만 사용: cd Backend/python && python -m unittest discover -s tests -v
외부 호출(Google Maps, SerpAPI, Gemini)은 전부 mock. 설치 안 된 무거운 의존성은
테스트에서만 가짜 모듈로 대체한다(설치돼 있으면 실제 모듈을 그대로 쓴다).
"""
import contextlib
import importlib
import json
import io
import math
import sys
import types
import unittest
from unittest import mock


def _install_stub(dotted_name):
    """dotted_name 을 import 할 수 없을 때만 MagicMock 모듈로 채운다."""
    try:
        importlib.import_module(dotted_name)
        return
    except ImportError:
        pass
    parts = dotted_name.split(".")
    for i in range(1, len(parts) + 1):
        name = ".".join(parts[:i])
        if name in sys.modules:
            continue
        try:
            importlib.import_module(name)
        except ImportError:
            sys.modules[name] = mock.MagicMock(name=f"stub:{name}")


def _install_geopy_stub_if_missing():
    try:
        importlib.import_module("geopy.distance")
        return
    except ImportError:
        pass

    class _Geodesic:
        def __init__(self, a, b):
            lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
            h = (math.sin((lat2 - lat1) / 2) ** 2
                 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2)
            self.km = 2 * 6371.0088 * math.asin(math.sqrt(h))

    geopy = types.ModuleType("geopy")
    distance = types.ModuleType("geopy.distance")
    distance.geodesic = _Geodesic
    geopy.distance = distance
    sys.modules["geopy"] = geopy
    sys.modules["geopy.distance"] = distance


for _name in ("numpy", "serpapi", "sklearn.cluster",
              "ortools.constraint_solver.routing_enums_pb2",
              "ortools.constraint_solver.pywrapcp",
              "google.generativeai", "google.api_core.exceptions"):
    _install_stub(_name)
_install_geopy_stub_if_missing()

from modules.generator_v2 import CourseGeneratorV2  # noqa: E402
from modules.recommender import PlaceRecommender  # noqa: E402

FAKE_MAPS_KEY = "FAKE-MAPS-KEY-do-not-leak"
DATE_TAG = "💏 데이트하기 좋은"


def _places(region="서울", n=5, duration=120):
    # 약 0.9km 간격으로 동쪽으로 이어지는 관광지
    return [{
        "id": f"spot_{i}",
        "name": f"관광지{i}",
        "region": region,
        "lat": 37.5665,
        "lng": 126.9780 + 0.01 * i,
        "rating": 4.5,
        "reviews": 100 - i,
        "duration_min": duration,
    } for i in range(1, n + 1)]


class _FakeGmaps:
    """호출마다 조회 위치 바로 옆(약 0.3km)의 새 식당 1곳을 돌려준다."""

    def __init__(self):
        self.calls = []

    def search_restaurants(self, **kwargs):
        self.calls.append(kwargs)
        lat, lng = kwargs["location"]
        n = len(self.calls)
        return {"results": [{
            "place_id": f"rest_{n}",
            "name": f"식당{n}",
            "geometry": {"location": {"lat": lat + 0.002, "lng": lng + 0.002}},
            "rating": 4.2,
            "user_ratings_total": 50,
            "formatted_address": f"서울 어딘가 {n}",
            "photos": [{"photo_reference": f"PHOTO_REF_{n}"}],
        }]}


def _build_generator(places):
    gen = CourseGeneratorV2.__new__(CourseGeneratorV2)
    with contextlib.redirect_stdout(io.StringIO()):
        recommender = PlaceRecommender(None, None)  # 키 없음: 실제 클라이언트 생성 안 함
    recommender.maps_key = FAKE_MAPS_KEY
    recommender.gmaps = _FakeGmaps()
    gen.recommender = recommender
    gen.used_restaurant_ids = set()

    gen._search_places_by_regions = mock.Mock(
        side_effect=lambda regions, limit: [dict(p) for p in places])

    def segment1(region_places, n_days):
        for p in region_places:
            p["day"] = 1
        return region_places

    gen.segmenter = mock.Mock()
    gen.segmenter.segment1 = mock.Mock(side_effect=segment1)

    def optimize(all_places):
        ordered = sorted(all_places, key=lambda p: p["id"])
        return {"Day 1": {"places": ordered}}

    gen.optimizer = mock.Mock()
    gen.optimizer.optimize = mock.Mock(side_effect=optimize)
    gen.processor = mock.Mock()  # Gemini 호출 없음, duration_min 유지
    return gen


def _run(tags):
    gen = _build_generator(_places())
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = gen.generate_full_course(["서울"], 1, tags)
    return gen, result, out.getvalue()


class GeneratorV2DiningTest(unittest.TestCase):

    def _assert_one_day_schedule(self, gen, result, logs):
        days = result["optimized_places"]
        self.assertEqual(len(days), 1)
        day = days[0]
        restaurants = [p for p in day if p.get("type") == "restaurant"]
        lunches = [p for p in restaurants if p.get("best_time") == "Lunch"]
        dinners = [p for p in restaurants if p.get("best_time") == "Dinner"]

        self.assertEqual(len(lunches), 1, [p.get("id") for p in day])
        self.assertEqual(len(dinners), 1, [p.get("id") for p in day])
        self.assertEqual(len(day), 7)
        self.assertEqual([p["id"] for p in day if p.get("type") != "restaurant"],
                         [f"spot_{i}" for i in range(1, 6)])

        # 120분 x 5곳: 2번째 장소 후 11:30 경과 → 점심, 4번째 장소 후 17:30 경과 → 저녁
        ids = [p["id"] for p in day]
        self.assertEqual(ids.index(lunches[0]["id"]), 2)
        self.assertEqual(ids.index(dinners[0]["id"]), 5)

        self.assertEqual(len(ids), len(set(ids)), "중복 id")
        for i, p in enumerate(day, start=1):
            self.assertEqual(p["day"], 1)
            self.assertEqual(p["visit_order"], i)
        for r in restaurants:
            self.assertIsInstance(r["lat"], float)
            self.assertIsInstance(r["lng"], float)
            self.assertTrue(r["name"])
            self.assertTrue(r["vicinity"])

        # 반경은 숫자(미터)여야 한다
        self.assertTrue(gen.recommender.gmaps.calls)
        for call in gen.recommender.gmaps.calls:
            self.assertIsInstance(call["radius"], int)
            self.assertGreater(call["radius"], 0)

        # API 키는 결과(사진 URL 포함)·로그 어디에도 나오면 안 된다
        self.assertNotIn(FAKE_MAPS_KEY, repr(result))
        self.assertNotIn(FAKE_MAPS_KEY, logs)
        for r in restaurants:
            self.assertNotIn("key=", r.get("photoUrl") or "")
            self.assertTrue(r.get("photo_reference", "").startswith("PHOTO_REF_"))
        return restaurants

    def test_empty_tags_adds_lunch_and_dinner(self):
        gen, result, logs = _run([])
        self._assert_one_day_schedule(gen, result, logs)

    def test_short_morning_skips_meal_search(self):
        gen = _build_generator(_places()[:1])
        with contextlib.redirect_stdout(io.StringIO()):
            gen.generate_full_course(["서울"], 1, [])
        self.assertEqual(len(gen.recommender.gmaps.calls), 0)

    def test_no_nearby_meals_bounded_search(self):
        gen = _build_generator(_places())
        search = mock.Mock(return_value={"results": []})
        gen.recommender.gmaps.search_restaurants = search
        with contextlib.redirect_stdout(io.StringIO()):
            result = gen.generate_full_course(["서울"], 1, [DATE_TAG])
        self.assertEqual(len(result["optimized_places"][0]), 5)
        self.assertGreaterEqual(search.call_count, 2)
        self.assertLessEqual(search.call_count, 4)

    def test_nonempty_tags_adds_lunch_and_dinner_with_tag_keyword(self):
        gen, result, logs = _run([DATE_TAG])
        self._assert_one_day_schedule(gen, result, logs)
        tag_word = gen.recommender.DINING_KEYWORDS[DATE_TAG]
        queries = [c["query"] for c in gen.recommender.gmaps.calls]
        self.assertTrue(any(tag_word in q and "점심" in q for q in queries), queries)
        self.assertTrue(any(tag_word in q and "저녁" in q for q in queries), queries)

    def test_find_restaurant_rejects_non_numeric_radius(self):
        gen = _build_generator(_places())
        with self.assertRaises(TypeError):
            gen._find_restaurant(_places()[0], "점심 맛집", [DATE_TAG])
        self.assertEqual(gen.recommender.gmaps.calls, [])


class PlacesMigrationTest(unittest.TestCase):
    @mock.patch("urllib.request.urlopen")
    def test_text_search_and_photo_use_places_v1(self, send):
        restaurant = {
            "id": "rest123", "displayName": {"text": "Lunch"},
            "location": {"latitude": 37.5, "longitude": 127.0},
            "rating": 4.5, "userRatingCount": 270, "formattedAddress": "Seoul",
            "photos": [{"name": "places/rest123/photos/img"}],
        }
        response = send.return_value.__enter__.return_value
        response.read.return_value = json.dumps({"places": [{}, restaurant]}).encode()
        gen = _build_generator(_places())
        gen.recommender = PlaceRecommender("fixture", FAKE_MAPS_KEY)
        origin = {"id": "spot", "lat": 37.5, "lng": 127.0}
        result = gen._find_restaurant(origin, "lunch", 3.0)
        self.assertEqual(send.call_count, 1, "Use Places v1 searchText")
        request = send.call_args.args[0]
        self.assertEqual(request.full_url, "https://places.googleapis.com/v1/places:searchText")
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(json.loads(request.data)["includedType"], "restaurant")
        self.assertNotIn("*", request.get_header("X-goog-fieldmask"))
        self.assertGreater(send.call_args.kwargs["timeout"], 0)
        meal = gen._format_restaurant(result, origin, "점심")
        self.assertEqual(meal["place_id"], "rest123")
        self.assertEqual(meal["reviews"], 270)
        self.assertEqual(meal["photo_reference"], "places/rest123/photos/img")
        self.assertNotIn(FAKE_MAPS_KEY, repr(meal))
        response.read.return_value = json.dumps(restaurant).encode()
        self.assertEqual(gen.recommender.gmaps.photo_name("rest123"), "places/rest123/photos/img")
        details = send.call_args.args[0]
        self.assertEqual(details.full_url, "https://places.googleapis.com/v1/places/rest123")
        self.assertEqual(details.get_header("X-goog-fieldmask"), "photos")


if __name__ == "__main__":
    unittest.main()
