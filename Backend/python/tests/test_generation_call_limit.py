"""일정 하나를 만들 때 Places를 부르는 횟수에는 상한이 있고, 넘으면 그때까지 만든 일정을 돌려준다."""
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

from tests.fake_places import CENTERS, generate, is_meal, meals, region_of, server, spots

LIMIT = 40
TAGS = ["💏 데이트하기 좋은"]
REGIONS = [*CENTERS, "대구"]  # Spring이 받는 최대 5곳


def worst(body):
    """호출이 가장 많은 경우: 지역마다 세 쪽을 모두 읽고, 끼니마다 태그로 찾지 못해 한 번 더 찾는다.

    점심을 찾지 못하면 하루가 저녁 시각까지 이어지지 않아 저녁은 찾지 않으므로 호출이 오히려 적다.
    """
    if is_meal(body):
        return meals(body) if body["textQuery"] in ("점심 맛집", "저녁 맛집") else {}
    page = int(body.get("pageToken", 0))
    found = spots(region_of(body), 60)["places"][page * 20:(page + 1) * 20]
    # 좌표가 없는 장소는 후보에서 빠지므로 목표를 채우지 못하고 다음 쪽을 읽는다.
    found = [place if i < 4 else {"id": place["id"]} for i, place in enumerate(found)]
    return {"places": found, "nextPageToken": str(page + 1)}


@mock.patch.dict(CENTERS, {"대구": (35.87, 128.6)})
class GenerationCallLimitTest(unittest.TestCase):
    def test_worst_five_day_trip_stays_under_the_limit(self):
        """화면은 5일까지만 보낸다. 지역 5곳 x 3쪽 + 5일 x 2끼 x 2번 = 35번."""
        with server(worst) as (app, places, _):
            status, body = generate(app, REGIONS, 5, TAGS)
        self.assertEqual((status, len(body["optimized_places"])), (200, 5))
        self.assertTrue(all(body["optimized_places"]))
        self.assertEqual(sum(not is_meal(request) for request in places.requests), 15)
        self.assertEqual(len(places.requests), 35)
        self.assertLess(len(places.requests), LIMIT)

    def test_calls_stop_at_the_limit_and_the_finished_trip_is_returned(self):
        with server(worst) as (app, places, output):
            status, body = generate(app, REGIONS, 10, TAGS)
        kinds = [[place["type"] for place in day] for day in body["optimized_places"]]
        self.assertEqual((status, len(kinds)), (200, 10))
        self.assertEqual([day.count("tourist_spot") for day in kinds], [5] * 10)
        # 장소 15번 뒤에 남은 25번으로 하루 4번씩 6일치 식당을 찾고, 나머지 날은 식당 없이 끝난다.
        self.assertEqual([day.count("restaurant") for day in kinds], [2] * 6 + [0] * 4)
        self.assertEqual(len(places.requests), LIMIT)
        self.assertIn("PlacesCallLimitError", output.getvalue())

    def test_each_trip_has_its_own_count(self):
        with server(worst) as (app, places, _):
            alone = generate(app, REGIONS, 5, TAGS)
            used = len(places.requests)
            with ThreadPoolExecutor(3) as pool:
                together = list(pool.map(lambda _: generate(app, REGIONS, 5, TAGS), range(3)))
        self.assertEqual(together, [alone] * 3)
        self.assertEqual(len(places.requests), used * 4)


if __name__ == "__main__":
    unittest.main()
