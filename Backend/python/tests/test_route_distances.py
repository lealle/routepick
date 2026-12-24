"""같은 두 장소의 거리는 한 번만 계산한다. 외부 호출은 없으며 좌표는 합성 데이터다."""
import contextlib
import io
import unittest
from unittest import mock

from tests.test_optimize_places import MISSING


def scattered(count):
    return [{"id": f"p{i}", "name": f"p{i}", "day": 1,
             "lat": 37.5 + (i * 37 % 41) / 400, "lng": 126.9 + (i * 23 % 31) / 300} for i in range(count)]


@unittest.skipIf(MISSING, f"requirements.txt 패키지 없음: {', '.join(MISSING)}")
class RouteDistancesTest(unittest.TestCase):
    def test_each_pair_is_measured_once(self):
        from modules import optimizer_v2

        with mock.patch.object(optimizer_v2, "geodesic", wraps=optimizer_v2.geodesic) as measured, \
                contextlib.redirect_stdout(io.StringIO()):
            day = optimizer_v2.RouteOptimizer().optimize(scattered(6))["Day 1"]["places"]

        self.assertEqual(sorted(p["id"] for p in day), [f"p{i}" for i in range(6)])
        self.assertEqual(measured.call_count, 15)  # 6곳에서 두 곳을 고르는 경우의 수

    def test_reported_distances_match_the_visiting_order(self):
        from geopy.distance import geodesic
        from modules import optimizer_v2

        with contextlib.redirect_stdout(io.StringIO()):
            day = optimizer_v2.RouteOptimizer().optimize(scattered(9))["Day 1"]["places"]

        self.assertEqual(day[0]["dist_from_prev_km"], 0.0)
        for before, after in zip(day, day[1:]):
            expected = geodesic((before["lat"], before["lng"]), (after["lat"], after["lng"])).km
            self.assertAlmostEqual(after["dist_from_prev_km"], expected, delta=0.006)


if __name__ == "__main__":
    unittest.main()
