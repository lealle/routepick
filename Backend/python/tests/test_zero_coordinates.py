"""Latitude or longitude 0 is a real position, not a missing one."""
import unittest

from tests.fake_places import generate, normal, post, server


class ZeroCoordinateTest(unittest.TestCase):
    def test_generated_distance_on_the_equator(self):
        with server() as (app, _, _):
            _, body = generate(app, ["적도"], 1)
        places = [p for p in body["optimized_places"][0] if p["type"] == "tourist_spot"]
        self.assertEqual({p["lat"] for p in places}, {0.0})
        moved = [p for p in places[1:] if p["visit_order"] > 1]
        self.assertTrue(all(p["dist_from_prev_km"] > 0 for p in moved), moved)

    def test_nearby_searches_around_zero(self):
        for lat, lng in ((0, 10.0), (51.5, 0)):
            with self.subTest(lat=lat, lng=lng), server(normal) as (app, places, _):
                _, body = post(app, "/nearby", {"places": [[{"id": "a", "name": "a", "lat": lat, "lng": lng}]]})
                self.assertEqual(len(places.requests), 1)
                self.assertEqual(len(body["recommendations"]), 1)

    def test_nearby_still_skips_a_place_without_coordinates(self):
        with server(normal) as (app, places, _):
            status, body = post(app, "/nearby", {"places": [[{"id": "a", "name": "a", "lat": None, "lng": 1}]]})
        self.assertEqual((status, body, places.requests), (200, {"recommendations": []}, []))


if __name__ == "__main__":
    unittest.main()
