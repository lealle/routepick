"""A place without a name is still searched around: its position is known, only the search words change."""
import json
import unittest

from tests.fake_places import post, server

LAT, LNG = 35.16, 129.16
UNNAMED = {"id": "place-x", "lat": LAT, "lng": LNG}
NAMED = {"id": "place-a", "name": "경복궁", "lat": 37.58, "lng": 126.97}


def one_meal(body):
    """One restaurant per search position, so each recommendation shows which search it came from."""
    center = body["locationBias"]["circle"]["center"]
    return {"places": [{
        "id": f"meal-{center['latitude']}", "displayName": {"text": "식당"},
        "location": center, "rating": 4.5, "userRatingCount": 40,
        "photos": [{"name": f"places/meal-{center['latitude']}/photos/1"}],
    }]}


def nearby(*days):
    with server(one_meal) as (app, places, _):
        status, body = post(app, "/nearby", {"places": list(days)})
    return status, body, places.requests


class NearbyUnnamedPlaceTest(unittest.TestCase):
    def assert_searched_by_position_only(self, place):
        status, body, requests = nearby([NAMED], [place])
        self.assertEqual(status, 200, body)
        # 앞선 추천과 이름 없는 장소의 추천이 순서대로 모두 남는다.
        self.assertEqual([(r["place_id"], r["photo_reference"]) for r in body["recommendations"]], [
            ("meal-37.58", "places/meal-37.58/photos/1"), (f"meal-{LAT}", f"places/meal-{LAT}/photos/1")])
        self.assertEqual([r["textQuery"] for r in requests], ["경복궁 근처 맛집", "맛집"])
        self.assertEqual(requests[1]["locationBias"]["circle"]["center"], {"latitude": LAT, "longitude": LNG})

    def test_name_key_missing(self):
        self.assert_searched_by_position_only(UNNAMED)

    def test_name_null(self):
        self.assert_searched_by_position_only({**UNNAMED, "name": None})

    def test_name_empty(self):
        self.assert_searched_by_position_only({**UNNAMED, "name": ""})

    def test_name_blank(self):
        self.assert_searched_by_position_only({**UNNAMED, "name": " \t "})

    def test_named_place_request_is_unchanged(self):
        _, _, requests = nearby([{**NAMED, "name": " 북촌 한옥마을 "}])
        self.assertEqual([r["textQuery"] for r in requests], [" 북촌 한옥마을  근처 맛집"])

    def test_placeholder_text_never_reaches_the_request_or_response(self):
        _, body, requests = nearby([UNNAMED])
        self.assertNotIn("이름 정보 없음", json.dumps([body, requests], ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
