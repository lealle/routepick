"""POST /optimize 의 fixed_day: 날짜를 고정한 장소는 그 날짜에 두고, 그 상태에서 방문 순서를 계산한다.

실행: cd Backend/python && python -B -m unittest tests.test_fixed_days -v
실제 KMeans·OR-Tools로 계산한다. 외부 호출은 없으며 좌표는 합성 데이터다.
"""
import unittest

from tests.test_day_order import PAIRS, ids, line
from tests.test_optimize_places import MISSING, FakeGemini, post, running_server


def fix(places, **days):
    return [{**p, "fixed_day": days[p["id"]]} if p["id"] in days else p for p in places]


@unittest.skipIf(MISSING, f"requirements.txt 패키지 없음: {', '.join(MISSING)}")
class FixedDayTest(unittest.TestCase):
    def send(self, places, days):
        with running_server(None) as (app, _):
            status, body = post(app, "/optimize", {"places": places, "days": days})
        self.assertEqual(FakeGemini.calls, 0)
        return status, body

    def optimize(self, places, days):
        status, body = self.send(places, days)
        self.assertEqual(status, 200)
        result = body["optimized_places"]
        self.assertCountEqual([p["id"] for day in result for p in day], [p["id"] for p in places])
        return result

    def test_moved_place_is_visited_in_travel_order_with_distances(self):
        """북쪽 장소 하나를 남쪽 날에 고정하면 그날의 끝에 들른다."""
        places = [{"id": n, "name": n, "lat": lat, "lng": 127.0} for n, lat in
                  (("s0", 35.0), ("s1", 35.1), ("s2", 35.2), ("n0", 37.0), ("n1", 37.1), ("n2", 37.2))]
        first, second = self.optimize(fix(places, s0=1, n0=1), 2)
        self.assertEqual([p["id"] for p in first], ["s0", "s1", "s2", "n0"])
        self.assertEqual(sorted(p["id"] for p in second), ["n1", "n2"])
        self.assertEqual([p["visit_order"] for p in first], [1, 2, 3, 4])
        self.assertAlmostEqual(first[3]["dist_from_prev_km"], 199.7, delta=1)

    def test_fixing_the_first_stop_on_the_last_day_reverses_the_trip(self):
        self.assertEqual(ids(self.optimize(fix(line(10, lat_step=0.44), p0=5), 5)), PAIRS[::-1])

    def test_fixed_days_that_already_match_change_nothing(self):
        places = line(10, lat_step=0.44)
        self.assertEqual(ids(self.optimize(fix(places, p0=1, p5=3, p9=5), 5)), PAIRS)

    def test_every_day_keeps_a_place_when_there_are_enough(self):
        places = line(10, lat_step=0.44)
        for fixed in ({"p0": 3}, {"p0": 2, "p1": 2, "p2": 2, "p3": 2}, {"p0": 5, "p9": 5, "p4": 1}):
            with self.subTest(fixed):
                result = ids(self.optimize(fix(places, **fixed), 5))
                self.assertEqual(len(result), 5)
                self.assertTrue(all(result))
                for place, day in fixed.items():
                    self.assertIn(place, result[day - 1])

    def test_all_fixed_places_stay_and_days_between_stay_empty(self):
        result = ids(self.optimize(fix(line(3, lat_step=0.1), p0=4, p1=2, p2=4), 5))
        self.assertEqual(result[:4], [[], ["p1"], [], ["p0", "p2"]])

    def test_same_coordinates_are_accepted(self):
        same = [{"id": f"p{i}", "name": f"p{i}", "lat": 37.5, "lng": 127.0} for i in range(4)]
        self.assertIn("p3", ids(self.optimize(fix(same, p3=2), 3))[1])

    def test_invalid_day_is_rejected(self):
        for value in (0, 6, "2", True, 1.0):
            with self.subTest(value=value):
                self.assertEqual(self.send(fix(line(3, lat_step=0.1), p0=value), 5), (422, {"detail": "INVALID_FIXED_DAY"}))

    def test_fixed_day_is_not_returned(self):
        result = self.optimize(fix(line(4, lat_step=0.1), p0=1), 2)
        self.assertFalse([p for day in result for p in day if "fixed_day" in p])


if __name__ == "__main__":
    unittest.main()
