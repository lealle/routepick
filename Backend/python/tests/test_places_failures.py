"""A Places failure is an error response, never a successful empty result, and reveals nothing about the request."""
import unittest
import urllib.error

from tests.fake_places import (FAKE_KEY, generate, http_error, is_meal, meals, normal, post, region_of, server,
                               spots)

FAILURES = {
    "403": lambda: http_error(403),
    "429": lambda: http_error(429),
    "500": lambda: http_error(500),
    "connection": lambda: urllib.error.URLError(f"provider-detail-text key={FAKE_KEY}"),
    "timeout": lambda: TimeoutError("provider-detail-text"),
    "not json": lambda: b"provider-body-text",
}
FAILED = (502, {"detail": "PLACES_SEARCH_FAILED"})
DAY = [{"id": "a", "name": "비밀 장소", "lat": 37.58, "lng": 126.97},
       {"id": "b", "name": "비밀 장소 둘", "lat": 37.58, "lng": 126.98}]


class PlacesFailureTest(unittest.TestCase):
    def assert_private(self, output, *request_values):
        for value in (FAKE_KEY, "provider-detail-text", "provider-body-text", "places.test", *request_values):
            self.assertNotIn(value, output.getvalue())

    def test_generate_reports_every_kind_of_failure(self):
        for name, failure in FAILURES.items():
            with self.subTest(name), server(lambda body: failure()) as (app, places, output):
                self.assertEqual(generate(app, ["서울"], 2, ["비밀 태그"]), FAILED)
                self.assertEqual(len(places.requests), 1)
                self.assert_private(output, "서울", "비밀 태그")

    def test_generate_does_not_pass_off_a_failed_region_as_an_empty_one(self):
        reply = lambda body: http_error(429) if region_of(body) == "부산" else normal(body)
        with server(reply) as (app, _, _):
            self.assertEqual(generate(app, ["서울", "부산"], 2), FAILED)

    def test_region_without_a_day_is_not_searched(self):
        reply = lambda body: http_error(403) if region_of(body) == "부산" else normal(body)
        with server(reply) as (app, places, _):
            self.assertEqual(generate(app, ["서울", "부산"], 1)[0], 200)
            self.assertEqual({region_of(b) for b in places.requests if not is_meal(b)}, {"서울"})

    def test_places_found_before_a_later_page_failed_are_kept(self):
        def reply(body):
            if is_meal(body):
                return meals(body)
            return http_error(500) if "pageToken" in body else {**spots("서울"), "nextPageToken": "t"}

        with server(reply) as (app, _, output):
            status, body = generate(app, ["서울"], 3)
        self.assertEqual((status, len(body["optimized_places"])), (200, 3))
        self.assertIn("status=500", output.getvalue())

    def test_failed_meal_search_keeps_the_itinerary_and_is_logged(self):
        with server(lambda body: http_error(429) if is_meal(body) else normal(body)) as (app, _, output):
            status, body = generate(app, ["서울"], 1)
            self.assertEqual((status, [p["type"] for p in body["optimized_places"][0]]), (200, ["tourist_spot"] * 5))
            self.assertIn("status=429", output.getvalue())
            self.assert_private(output, "서울")

    def test_nearby_reports_every_kind_of_failure(self):
        for name, failure in FAILURES.items():
            with self.subTest(name), server(lambda body: failure()) as (app, _, output):
                self.assertEqual(post(app, "/nearby", {"places": [DAY]}), FAILED)
                self.assert_private(output, "비밀 장소")

    def test_nearby_failure_with_nothing_else_found_is_a_failure(self):
        answers = [http_error(429), {}]
        with server(lambda body: answers.pop(0)) as (app, _, _):
            self.assertEqual(post(app, "/nearby", {"places": [DAY]}), FAILED)

    def test_nearby_keeps_what_was_found_when_one_search_fails(self):
        answers = [http_error(429), {"places": [{**spots("서울", 1)["places"][0], "id": "meal"}]}]
        with server(lambda body: answers.pop(0)) as (app, _, _):
            status, body = post(app, "/nearby", {"places": [DAY]})
        self.assertEqual((status, [r["place_id"] for r in body["recommendations"]]), (200, ["meal"]))

    def test_nearby_without_results_is_still_a_normal_empty_result(self):
        with server(lambda body: {}) as (app, _, output):
            self.assertEqual(post(app, "/nearby", {"places": [DAY]}), (200, {"recommendations": []}))
            self.assert_private(output, "비밀 장소")

    def test_unexpected_nearby_error_is_not_a_success(self):
        with server() as (app, _, _):
            self.assertEqual(post(app, "/nearby", {"places": DAY}), (500, {"detail": "NEARBY_FAILED"}))

    def test_failure_is_visible_where_standard_output_is_discarded(self):
        """providers_entry.py throws stdout away, so the reason has to go through logging."""
        with self.assertLogs("places", "WARNING") as logs, server(lambda body: http_error(403)) as (app, _, _):
            generate(app, ["서울"], 1)
        self.assertEqual([r.getMessage() for r in logs.records], ["Places search failed: HTTPError status=403"])


if __name__ == "__main__":
    unittest.main()
