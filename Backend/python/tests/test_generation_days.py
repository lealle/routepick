"""The n-th list in a generated itinerary is the n-th day, even when a region has no places."""
import unittest

from tests.fake_places import generate, normal, region_of, server, spots


def empty(*regions):
    return lambda body: {} if region_of(body) in regions else normal(body)


class GenerationDaysTest(unittest.TestCase):
    def regions_by_day(self, regions, days, reply=normal):
        with server(reply) as (app, _, _):
            status, body = generate(app, regions, days)
        self.assertEqual(status, 200)
        result = body["optimized_places"]
        for number, places in enumerate(result, start=1):
            self.assertEqual([p["day"] for p in places], [number] * len(places))
            self.assertEqual([p["visit_order"] for p in places], list(range(1, len(places) + 1)))
        ids = [p["id"] for places in result for p in places]
        self.assertEqual(len(ids), len(set(ids)))
        return [sorted({p["region"] for p in places}) for places in result]

    def test_empty_first_region_does_not_pull_later_days_forward(self):
        self.assertEqual(self.regions_by_day(["부산", "서울"], 4, empty("부산")), [[], [], ["서울"], ["서울"]])

    def test_empty_middle_and_last_regions_keep_their_days(self):
        self.assertEqual(self.regions_by_day(["서울", "부산", "제주"], 3, empty("부산")), [["서울"], [], ["제주"]])
        self.assertEqual(self.regions_by_day(["서울", "부산"], 3, empty("부산")), [["서울"], ["서울"], []])

    def test_fewer_places_than_days_leaves_the_rest_of_the_region_empty(self):
        few = lambda body: spots("부산", 1) if region_of(body) == "부산" else normal(body)
        self.assertEqual(self.regions_by_day(["부산", "서울"], 4, few), [["부산"], [], ["서울"], ["서울"]])

    def test_normal_results_have_one_list_per_day(self):
        for days in (1, 2, 5, 10):
            with self.subTest(days=days):
                self.assertEqual(self.regions_by_day(["서울"], days, lambda b: spots("서울", 60)
                                 if region_of(b) else normal(b)), [["서울"]] * days)

    def test_repeated_region_fills_every_day(self):
        self.assertEqual(self.regions_by_day(["서울", "서울"], 2), [["서울"], ["서울"]])

    def test_days_outside_the_range_are_rejected_before_searching(self):
        """The same range as Spring (AiGenerationRequest) and /optimize."""
        with server() as (app, places, _):
            for days in (0, 11):
                with self.subTest(days=days):
                    self.assertEqual(generate(app, ["서울"], days)[0], 422)
        self.assertEqual(places.requests, [])

    def test_nothing_found_anywhere_is_still_a_normal_empty_result(self):
        with server(lambda body: {}) as (app, _, _):
            self.assertEqual(generate(app, ["서울", "부산"], 3), (200, {"optimized_places": []}))


if __name__ == "__main__":
    unittest.main()
