"""Compose contract, using only generated configuration and synthetic values."""
import json
import os
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]


def config(live):
    cli = ["docker", "compose", "--env-file", os.devnull, "-f", "compose.yaml"]
    if live:
        cli += ["-f", "compose.providers.yaml"]
    env = {k: v for k, v in os.environ.items() if not k.startswith("COMPOSE_")}
    env.update(VITE_GOOGLE_MAPS_API_KEY="test-only")
    return json.loads(subprocess.check_output(cli + ["config", "--format", "json"], cwd=ROOT, env=env))


class Storage(unittest.TestCase):
    def test_saved_data_survives_recreation(self):
        dev, live = config(False), config(True)
        volumes = []
        for stack in (dev, live):
            api = stack["services"]["api"]
            mounts = [v for v in api["volumes"] if v["target"] == "/data"]
            self.assertEqual(len(mounts), 1, "API needs persistent local storage")
            mount = mounts[0]
            self.assertEqual(mount["type"], "volume")
            self.assertFalse(mount.get("read_only", False))
            name = mount["source"]
            volumes.append(stack["volumes"][name]["name"])
            for service in ("ai", "web"):
                self.assertNotIn(name, [v["source"] for v in stack["services"][service]["volumes"]])
        self.assertNotEqual(*volumes)

    def test_api_accepts_the_published_web_address(self):
        for live in (False, True):
            services = config(live)["services"]
            port = services["web"]["ports"][0]["published"]
            allowed = services["api"]["environment"]["APP_CORS_ALLOWEDORIGINS"].split(",")
            self.assertEqual(sorted(allowed), [f"http://127.0.0.1:{port}", f"http://localhost:{port}"])

    def test_launch_script_uses_the_persistent_volume(self):
        launch = (ROOT / "dev/api.sh").read_text(encoding="utf-8")
        self.assertIn("jdbc:h2:file:/data/", launch)
        self.assertIn("SPRING_JPA_HIBERNATE_DDL_AUTO=update", launch)

    def test_login_key_is_kept_with_the_accounts(self):
        launch = (ROOT / "dev/api.sh").read_text(encoding="utf-8")
        self.assertIn('SECRETKEY="$(cat /data/login.key)"', launch)
        self.assertIn("if [ ! -s /data/login.key ]", launch)

    def test_web_does_not_scan_files_nonstop(self):
        for live in (False, True):
            env = config(live)["services"]["web"]["environment"]
            self.assertGreaterEqual(int(env.get("CHOKIDAR_INTERVAL", 100)), 1000)
