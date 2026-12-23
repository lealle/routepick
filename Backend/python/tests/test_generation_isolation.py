"""Requests running at the same time must not see each other's restaurants."""
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

from tests.fake_places import generate, is_meal, normal, region_of, server


def restaurants(body):
    return [p["place_id"] for day in body["optimized_places"] for p in day if p["type"] == "restaurant"]


def run_now(work):
    """Run another request to completion on its own thread, as a second worker would."""
    thread = threading.Thread(target=work)
    thread.start()
    thread.join()


class GenerationIsolationTest(unittest.TestCase):
    def test_request_finishing_in_between_does_not_take_restaurants_away(self):
        with server() as (app, _, _):
            alone = restaurants(generate(app, ["서울"], 1)[1])
        self.assertEqual(len(alone), 2)

        other = {}

        def reply(body):
            if not is_meal(body) and not other:
                other["started"] = True
                run_now(lambda: other.update(body=generate(app, ["서울"], 1)[1]))
            return normal(body)

        with server(reply) as (app, _, _):
            first = restaurants(generate(app, ["서울"], 1)[1])
        self.assertEqual(restaurants(other["body"]), alone)
        self.assertEqual(first, alone)

    def test_request_starting_in_between_does_not_cause_a_repeat(self):
        state = {"meals": 0}

        def reply(body):
            if region_of(body) == "부산":
                return {}
            if is_meal(body):
                state["meals"] += 1
                if state["meals"] == 2:
                    run_now(lambda: generate(app, ["부산"], 1))
            return normal(body)

        with server(reply) as (app, _, _):
            picked = restaurants(generate(app, ["서울"], 2)[1])
        self.assertEqual(len(picked), 4)
        self.assertEqual(len(set(picked)), 4)

    def test_parallel_requests_match_the_same_requests_alone(self):
        jobs = [(["서울"], 3), (["부산"], 2), (["서울", "제주"], 4), (["제주"], 1)] * 3
        with server() as (app, _, _):
            alone = [generate(app, *job) for job in jobs]
            with ThreadPoolExecutor(4) as pool:
                together = list(pool.map(lambda job: generate(app, *job), jobs))
        self.assertEqual(together, alone)


if __name__ == "__main__":
    unittest.main()
