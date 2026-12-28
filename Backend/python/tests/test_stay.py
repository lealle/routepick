"""POST /stay: 장소 한 곳의 체류 시간. Gemini는 요청마다 많아도 한 번, 답을 쓸 수 없으면 null."""
import contextlib
import json
import unittest
from unittest import mock

from google.api_core.exceptions import DeadlineExceeded, NotFound, ResourceExhausted, ServiceUnavailable

from tests.fake_places import post, server

OSAKA = {"name": "오사카성", "types": ["museum"]}


def says(text):
    return mock.Mock(text=text)


@contextlib.contextmanager
def stay(*answers, gemini_key="fake-gemini-key"):
    """답이나 예외를 차례로 주는 가짜 Gemini. (앱, 호출 mock, sleep mock, Places, 출력)"""
    with mock.patch("google.generativeai.GenerativeModel") as model, mock.patch("google.generativeai.configure"), \
            mock.patch("time.sleep") as sleep, server(gemini_key=gemini_key) as (app, places, output):
        ask = model.return_value.generate_content
        ask.side_effect = answers
        yield app, ask, sleep, places, output


class StayTest(unittest.TestCase):
    def assert_null_after_one_call(self, answer):
        with stay(answer, says('{"minutes": 90}')) as (app, ask, sleep, _, _):
            self.assertEqual(post(app, "/stay", OSAKA), (200, {"minutes": None}))
            self.assertEqual((ask.call_count, sleep.call_count), (1, 0))

    def test_one_short_call_with_only_name_and_types(self):
        with stay(says('{"minutes": 90}')) as (app, ask, sleep, places, _):
            body = {"name": "  오사카성 ", "types": ["museum", "tourist_attraction"], "address": "private-address"}
            self.assertEqual(post(app, "/stay", body), (200, {"minutes": 90}))
            self.assertEqual((ask.call_count, sleep.call_count, len(places.requests)), (1, 0, 0))
            prompt = ask.call_args.args[0]
            self.assertIn('{"name": "오사카성", "types": ["museum", "tourist_attraction"]}', prompt)
            self.assertNotIn("private-address", prompt)
            self.assertEqual(ask.call_args.kwargs["request_options"], {"timeout": 8, "retry": None})

    def test_range_limits_are_accepted(self):
        for minutes in (5, 480):
            with self.subTest(minutes=minutes), stay(says(json.dumps({"minutes": minutes}))) as (app, *_):
                self.assertEqual(post(app, "/stay", OSAKA), (200, {"minutes": minutes}))

    def test_unusable_answer_is_null(self):
        for text in ("", "about 90 minutes", "[90]", "90", "null", "{}", '{"minutes": null}', '{"minutes": "90"}',
                     '{"minutes": 90.5}', '{"minutes": true}', '{"minutes": 4}', '{"minutes": 481}',
                     '{"minutes": -90}', '{"minutes": NaN}'):
            with self.subTest(text=text):
                self.assert_null_after_one_call(says(text))

    def test_blocked_answer_is_null(self):
        blocked = mock.Mock()
        type(blocked).text = mock.PropertyMock(side_effect=ValueError("no candidates"))
        self.assert_null_after_one_call(blocked)

    def test_failure_is_null_without_retry(self):
        for error in (DeadlineExceeded("x"), ResourceExhausted("Please retry in 1s."), ServiceUnavailable("x"),
                      RuntimeError("x")):
            with self.subTest(error=type(error).__name__):
                self.assert_null_after_one_call(error)

    def test_no_key_is_null_without_a_call(self):
        with stay(says('{"minutes": 90}'), gemini_key=None) as (app, ask, *_):
            self.assertEqual(post(app, "/stay", OSAKA), (200, {"minutes": None}))
            self.assertEqual(ask.call_count, 0)

    def test_name_answer_and_error_text_are_not_logged(self):
        for answer in (says("answer-secret"), RuntimeError("provider-secret fake-gemini-key")):
            with stay(answer) as (app, _, _, _, output):
                post(app, "/stay", OSAKA)
                for text in ("오사카성", "answer-secret", "provider-secret", "fake-gemini-key"):
                    self.assertNotIn(text, output.getvalue())

    def test_failure_leaves_only_task_type_and_status_in_the_log(self):
        for answer, line in ((NotFound("provider-secret 오사카성"), "Gemini failed: stay NotFound status=404"),
                             (RuntimeError("provider-secret"), "Gemini failed: stay RuntimeError status=None"),
                             (says("answer-secret"), "Gemini failed: stay JSONDecodeError status=None")):
            with self.subTest(line=line), stay(answer) as (app, *_), self.assertLogs("gemini", "WARNING") as logs:
                post(app, "/stay", OSAKA)
                self.assertEqual([record.getMessage() for record in logs.records], [line])
                self.assertTrue(all(record.exc_info is None for record in logs.records))

    def test_input_limits(self):
        accepted = ({"name": "가" * 100, "types": []}, {"name": " " * 60 + "a" * 100 + " ", "types": ["a" * 50]},
                    {"name": "a", "types": ["type_1"] * 8})
        rejected = ({"types": []}, {"name": "", "types": []}, {"name": "   ", "types": []},
                    {"name": "a" * 101, "types": []}, {"name": 1, "types": []}, {"name": "a", "types": None},
                    {"name": "a", "types": "museum"}, {"name": "a", "types": ["a"] * 9}, {"name": "a", "types": [""]},
                    {"name": "a", "types": ["a" * 51]}, {"name": "a", "types": ["Museum"]},
                    {"name": "a", "types": ["art-gallery"]}, {"name": "a", "types": ["museum\n"]},
                    {"name": "a", "types": ["박물관"]})
        for bodies, status, calls in ((accepted, 200, 1), (rejected, 422, 0)):
            for body in bodies:
                with self.subTest(body=body), stay(says('{"minutes": 90}')) as (app, ask, *_):
                    self.assertEqual((post(app, "/stay", body)[0], ask.call_count), (status, calls))

    def test_internal_key_is_required(self):
        with stay(says('{"minutes": 90}')) as (app, ask, *_), \
                mock.patch("tests.fake_places.INTERNAL_KEY", "wrong"):
            self.assertEqual(post(app, "/stay", OSAKA)[0], 401)
            self.assertEqual(ask.call_count, 0)


if __name__ == "__main__":
    unittest.main()
