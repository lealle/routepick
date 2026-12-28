"""Gemini 호출은 정한 시간 안에 끝나고, 넘으면 체류시간·추천시간대 기본값으로 이어진다."""
import contextlib
import io
import unittest
from unittest import mock

from google.api_core.exceptions import DeadlineExceeded, NotFound, ResourceExhausted

from modules import enricher


class Clock:
    """time.sleep 만큼만 흐르는 시계."""

    def __init__(self):
        self.now, self.waits = 0.0, []

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.waits.append(seconds)
        self.now += seconds


class GeminiTimeoutTest(unittest.TestCase):
    def process(self, *answers):
        """답이나 예외를 차례로 주는 가짜 Gemini로 장소 하나를 보강한다. (장소, 호출 목록, 시계)"""
        clock = Clock()
        with mock.patch("google.generativeai.GenerativeModel") as model, mock.patch("google.generativeai.configure"), \
                mock.patch("time.sleep", clock.sleep), mock.patch("time.monotonic", clock.monotonic), \
                contextlib.redirect_stdout(io.StringIO()):
            ask = model.return_value.generate_content
            ask.side_effect = answers
            places = enricher.PlaceProcessor("fake-gemini-key").process([{"id": "a", "name": "경복궁", "lat": 37.5, "lng": 127.0}])
        return places[0], ask.call_args_list, clock

    def assert_defaults(self, place):
        self.assertEqual((place["name"], place["duration_min"], place["best_time"]), ("경복궁", 90, "Anytime"))

    def test_every_call_has_a_time_limit_and_no_hidden_retries(self):
        # 라이브러리 기본값은 한 번에 600초이고, 503이면 보이지 않게 600초까지 다시 부른다.
        place, calls, _ = self.process(mock.Mock(text='{"경복궁": {"duration": 45, "best_time": "Night"}}'))
        self.assertEqual((place["duration_min"], place["best_time"]), (45, "Night"))
        self.assertEqual([call.kwargs.get("request_options") for call in calls], [{"timeout": 20, "retry": None}])

    def test_timeout_falls_back_to_defaults_without_asking_again(self):
        place, calls, _ = self.process(DeadlineExceeded("504 Deadline Exceeded"))
        self.assert_defaults(place)
        self.assertEqual(len(calls), 1)

    def test_failure_leaves_only_task_type_and_status_in_the_log(self):
        for answers, line in (([NotFound("provider-secret 경복궁")], "Gemini failed: places NotFound status=404"),
                              ([ResourceExhausted("Please retry in 3600s.")], "Gemini failed: places ResourceExhausted status=429"),
                              ([ResourceExhausted("Please retry in 1s.")] * 9, "Gemini failed: places ResourceExhausted status=429")):
            with self.subTest(line=line, answers=len(answers)), self.assertLogs("gemini", "WARNING") as logs:
                place, _, _ = self.process(*answers)
                self.assert_defaults(place)
                self.assertEqual([record.getMessage() for record in logs.records], [line], "마지막에 한 번만 남긴다")

    def test_one_model_that_is_still_served(self):
        # gemini-2.5-flash-lite는 2026-12-28에 404로 거절됐다.
        with mock.patch("google.generativeai.GenerativeModel") as model, mock.patch("google.generativeai.configure"):
            enricher.PlaceProcessor("fake-gemini-key")
        model.assert_called_once_with("gemini-3.5-flash-lite")

    def test_long_retry_hint_is_not_waited_for(self):
        place, calls, clock = self.process(ResourceExhausted("Please retry in 3600s."))
        self.assert_defaults(place)
        self.assertEqual((len(calls), clock.waits), (1, [2]))

    def test_short_retry_hint_is_still_followed(self):
        place, calls, _ = self.process(ResourceExhausted("Please retry in 5s."),
                                       mock.Mock(text='{"경복궁": {"duration": 45, "best_time": "Night"}}'))
        self.assertEqual((place["duration_min"], len(calls)), (45, 2))

    def test_all_attempts_end_before_spring_stops_waiting(self):
        for hint in ("Please retry in 1s.", "Please retry in 27s.", "quota"):
            with self.subTest(hint=hint):
                place, calls, clock = self.process(*[ResourceExhausted(hint)] * 9)
                self.assert_defaults(place)
                self.assertLessEqual(len(calls), 3)
                self.assertLess(clock.now + enricher.CALL_SECONDS, 90)  # AiGenerationProperties.readTimeout


if __name__ == "__main__":
    unittest.main()
