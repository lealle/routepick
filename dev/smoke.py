"""Exercise the local Compose stack without printing tokens or response data."""
import json
import os
import secrets
import time
import unittest
from urllib.error import URLError
from urllib.request import Request, urlopen

PORT = int(os.getenv("ROUTEPICK_PORT", "5173"))
if PORT == 5174:
    raise SystemExit("Use smoke.py only on the fixture stack. Port 5174 is reserved for live providers.")
BASE = "http://127.0.0.1:" + str(PORT)


def call(path, data=None, token=None, origin=BASE):
    # Browsers send Origin on POST. Without it this check would miss a CORS rejection.
    headers = {"Content-Type": "application/json", "Origin": origin}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = Request(BASE + "/sts/api/" + path, headers=headers,
                  data=json.dumps(data).encode() if data is not None else None)
    with urlopen(req, timeout=10) as res:
        return res.status, json.load(res)


class LocalStack(unittest.TestCase):
    def test_survey(self):
        try:
            with urlopen(BASE, timeout=5) as page:
                self.assertIn(b'id="root"', page.read())
        except URLError:
            self.fail("RoutePick UI must be available on loopback")
        tag = secrets.token_hex(5)
        _, auth = call("v1/auth/register", dict(email=tag+"@example.invalid",
                       password=secrets.token_urlsafe(18), nickname=tag, over14=True, termsAgreed=True))
        token = auth["access_token"]
        code, job = call("ai/generations", dict(destination=["Seoul"], days=2, tags=[]), token)
        self.assertEqual(code, 202)
        for _ in range(30):
            if job["status"] in ("DONE", "FAILED"):
                break
            time.sleep(0.2)
            _, job = call("ai/generations/" + job["jobId"], token=token)
        self.assertEqual(job["status"], "DONE")
        days = job["result"]["optimized_places"]
        self.assertEqual(len(days), 2)
        self.assertTrue(all(days))
        _, route = call("ai/optimize", dict(places=days[0], days=1), token)
        self.assertEqual(route["optimized_places"][0], days[0])
        _, nearby = call("ai/nearby", dict(places=days), token, origin=f"http://localhost:{PORT}")
        self.assertIn("recommendations", nearby)


if __name__ == "__main__":
    unittest.main()
