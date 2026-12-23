"""POST /optimize 회귀 테스트: 날짜 번호가 이동 순서를 따르고 장소 묶음은 그대로인지 확인한다.

실행: cd Backend/python && python -B -m unittest tests.test_day_order -v
실제 KMeans·OR-Tools로 계산한다. 외부 호출은 없으며 좌표는 합성 데이터다.
"""
import unittest

from tests.test_optimize_places import MISSING, FakeGemini, post, running_server


def line(count, lat_step=0.0, lng_step=0.0):
    return [{"id": f"p{i}", "name": f"p{i}", "lat": 34 + lat_step * i, "lng": 126 + lng_step * i}
            for i in range(count)]


def ids(days):
    return [sorted(p["id"] for p in day) for day in days]


IN_ORDER = [f"p{i}" for i in range(10)]
PAIRS = [["p0", "p1"], ["p2", "p3"], ["p4", "p5"], ["p6", "p7"], ["p8", "p9"]]


@unittest.skipIf(MISSING, f"requirements.txt 패키지 없음: {', '.join(MISSING)}")
class DayOrderTest(unittest.TestCase):
    def optimize(self, places, days):
        with running_server(None) as (app, _):
            status, body = post(app, "/optimize", {"places": places, "days": days})
        self.assertEqual((status, FakeGemini.calls), (200, 0))
        return body["optimized_places"]

    def test_north_south_days_follow_the_line(self):
        self.assertEqual(ids(self.optimize(line(10, lat_step=0.44), 5)), PAIRS)

    def test_east_west_days_follow_the_line(self):
        result = ids(self.optimize(line(10, lng_step=0.36), 5))
        self.assertEqual(len(result), 5)
        self.assertEqual([p for day in result for p in day], IN_ORDER)

    def test_days_follow_the_wider_axis_when_both_vary(self):
        places = line(10, lat_step=0.44)
        for i, place in enumerate(places):
            place["lng"] += (i * 7 % 10) * 0.02
        result = ids(self.optimize(places, 5))
        self.assertEqual(len(result), 5)
        self.assertEqual([p for day in result for p in day], IN_ORDER)

    def test_direction_of_the_sent_itinerary_is_kept(self):
        north_first = line(10, lat_step=0.44)[::-1]
        self.assertEqual(ids(self.optimize(north_first, 5)), PAIRS[::-1])

    def test_optimizing_again_keeps_the_same_days(self):
        first = self.optimize(line(10, lat_step=0.44)[::-1], 5)
        again = self.optimize([p for day in first for p in day], 5)
        self.assertEqual(ids(again), ids(first))

    def test_only_day_numbers_change_not_the_groups(self):
        from sklearn.cluster import KMeans

        places = [{"id": f"p{i}", "name": f"p{i}", "lat": 34 + (i * 37 % 41) / 10, "lng": 126 + (i * 23 % 31) / 10}
                  for i in range(30)]
        for days in range(1, 11):
            coords = [[p["lat"], p["lng"]] for p in places]
            labels = KMeans(n_clusters=days, random_state=42, n_init=10).fit(coords).labels_
            groups = sorted(sorted(p["id"] for p, label in zip(places, labels) if label == day)
                            for day in range(days))
            result = self.optimize(places, days)
            self.assertEqual(sorted(ids(result)), groups)
            self.assertEqual([{p["day"] for p in day} for day in result], [{n} for n in range(1, days + 1)])
            self.assertEqual(sorted((p["id"], p["lat"], p["lng"]) for day in result for p in day),
                             sorted((p["id"], p["lat"], p["lng"]) for p in places))

    def test_fewer_places_than_days_still_returns_only_filled_days(self):
        self.assertEqual(ids(self.optimize(line(2, lat_step=1), 5)), [["p0"], ["p1"]])

    def test_places_at_the_same_spot_are_all_kept(self):
        result = self.optimize(line(4), 3)
        self.assertEqual(sorted(p["id"] for day in result for p in day), ["p0", "p1", "p2", "p3"])


if __name__ == "__main__":
    unittest.main()
