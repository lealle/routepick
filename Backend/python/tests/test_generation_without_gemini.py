"""/generate never used what Gemini answered, so it must not ask or wait for it."""
import json
import unittest
from contextlib import contextmanager
from unittest import mock

from google.api_core.exceptions import ResourceExhausted, ServiceUnavailable

from tests.fake_places import CENTERS, generate, http_error, is_meal, normal, server


def answer(prompt, **_options):
    """45 minutes and Night for every place: visibly different from the defaults."""
    names = prompt.split("List: ")[1].split("\n")[0].split(", ")
    return mock.Mock(text=json.dumps({name: {"duration": 45, "best_time": "Night"} for name in names}))


@contextmanager
def generation(gemini=answer, reply=normal):
    """The real service with a Gemini key. Yields (app, Gemini calls, recorded waits)."""
    with mock.patch("google.generativeai.GenerativeModel") as model, \
            mock.patch("google.generativeai.configure"), mock.patch("time.sleep") as sleep, \
            server(reply, gemini_key="fake-gemini-key") as (app, _, _):
        model.return_value.generate_content.side_effect = gemini
        yield app, model.return_value.generate_content, sleep


class GenerationWithoutGeminiTest(unittest.TestCase):
    def assert_no_call_and_no_wait(self, gemini):
        with generation(gemini) as (app, calls, sleep):
            status, body = generate(app, ["서울", "부산"], 3)
        self.assertEqual((status, len(body["optimized_places"])), (200, 3))
        self.assertEqual((calls.call_count, sleep.call_args_list), (0, []))

    def test_no_call_or_wait_when_gemini_would_answer(self):
        self.assert_no_call_and_no_wait(answer)

    def test_no_call_or_wait_when_gemini_is_over_quota(self):
        self.assert_no_call_and_no_wait(ResourceExhausted("Please retry in 40s."))

    def test_no_call_or_wait_when_gemini_is_unavailable(self):
        self.assert_no_call_and_no_wait(ServiceUnavailable("overloaded"))

    def test_default_stay_and_meal_positions_are_kept(self):
        with generation() as (app, _, _):
            _, body = generate(app, ["서울"], 1)
        day = body["optimized_places"][0]
        # 09:00 + 90분씩: 두 번째 장소 뒤 점심(12:00), 다섯 번째 장소 뒤 저녁(17:30)
        self.assertEqual([(p["type"], p["duration_min"], p["best_time"]) for p in day], [
            ("tourist_spot", 90, "Anytime"), ("tourist_spot", 90, "Anytime"), ("restaurant", 60, "Lunch"),
            ("tourist_spot", 90, "Anytime"), ("tourist_spot", 90, "Anytime"), ("tourist_spot", 90, "Anytime"),
            ("restaurant", 90, "Dinner")])
        self.assertEqual([p["visit_order"] for p in day], [1, 2, 3, 4, 5, 6, 7])
        self.assertEqual({p["lat"] for p in day}, {CENTERS["서울"][0]})

    def test_places_failure_is_still_an_error(self):
        with generation(reply=lambda body: http_error(429)) as (app, _, _):
            self.assertEqual(generate(app, ["서울"], 1), (502, {"detail": "PLACES_SEARCH_FAILED"}))

    def test_restaurant_failure_still_returns_the_places(self):
        with generation(reply=lambda b: http_error(429) if is_meal(b) else normal(b)) as (app, _, _):
            status, body = generate(app, ["서울"], 1)
        self.assertEqual((status, [p["type"] for p in body["optimized_places"][0]]), (200, ["tourist_spot"] * 5))


if __name__ == "__main__":
    unittest.main()
