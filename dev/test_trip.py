"""Trip launcher tests. Synthetic values only; no containers, no tunnel."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import trip

SHARE = "--allow-shared-google-key"
LOCAL = "--local-env"
KEYS = {"GEMINI_API_KEY": "mock-gemini", "GOOGLE_MAPS_API_KEY": "mock-maps",
        "VITE_GOOGLE_MAPS_API_KEY": "mock-browser"}


class TripLauncher(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        root = patch.object(trip, "ROOT", self.root)
        root.start()
        self.addCleanup(root.stop)

    def launch(self, *args, env=None, ready=True, program="cloudflared"):
        out = StringIO()
        with patch.dict(os.environ, env or {}, clear=True), \
                patch("sys.argv", ["trip.py", *args]), \
                patch("sys.stdin.isatty", return_value=False), \
                patch.object(trip, "server_ready", return_value=ready), \
                patch.object(trip, "find_cloudflared", return_value=program), \
                patch("subprocess.call", return_value=0) as call, \
                redirect_stdout(out), redirect_stderr(out):
            code = trip.main()
        for value in KEYS.values():
            self.assertNotIn(value, out.getvalue())
            self.assertNotIn(value, str([c.args for c in call.call_args_list]))
        return code, call, out.getvalue()

    def mails(self, text):
        (self.root / trip.MAILS).write_text(text, encoding="utf-8")

    def test_up_uses_its_own_project(self):
        code, call, _ = self.launch("up", env=KEYS)
        self.assertEqual(code, 0)
        command = call.call_args.args[0]
        self.assertEqual(command[command.index("-p") + 1], "routepick-trip")
        self.assertIn("compose.trip.yaml", command)
        self.assertEqual(call.call_args.kwargs["env"]["GEMINI_API_KEY"], "mock-gemini")

    def test_missing_keys_do_not_start(self):
        code, call, out = self.launch("up", env={"GEMINI_API_KEY": "mock-gemini"})
        self.assertEqual(code, 2)
        call.assert_not_called()
        self.assertIn("VITE_GOOGLE_MAPS_API_KEY", out)

    def test_shared_key_needs_the_flag(self):
        env = {k: KEYS[k] for k in ("GEMINI_API_KEY", "GOOGLE_MAPS_API_KEY")}
        shared = {**env, "VITE_GOOGLE_MAPS_API_KEY": "mock-maps"}
        self.assertEqual(self.launch("up", env=shared)[0], 2)
        self.assertEqual(self.launch("up", SHARE, env=shared)[0], 0)
        _, call, _ = self.launch("up", SHARE, env=env)
        self.assertEqual(call.call_args.kwargs["env"]["VITE_GOOGLE_MAPS_API_KEY"], "mock-maps")

    def test_gemini_key_never_reaches_the_browser(self):
        env = {**KEYS, "VITE_GOOGLE_MAPS_API_KEY": "mock-gemini"}
        self.assertEqual(self.launch("up", SHARE, env=env)[0], 2)

    def test_local_file_fills_only_known_missing_keys(self):
        path = self.root / ".env.providers.local"
        path.write_text('# note\nGEMINI_API_KEY="mock-gemini"\nGOOGLE_MAPS_API_KEY=mock-maps\n', encoding="utf-8-sig")
        code, call, _ = self.launch("up", LOCAL, env={"VITE_GOOGLE_MAPS_API_KEY": "mock-browser"})
        self.assertEqual(code, 0)
        self.assertEqual(call.call_args.kwargs["env"]["GEMINI_API_KEY"], "mock-gemini")
        path.write_text("OTHER=mock-gemini\n", encoding="utf-8")
        self.assertEqual(self.launch("up", LOCAL, env=KEYS)[0], 2)

    def test_stop_keeps_containers_and_data(self):
        _, call, _ = self.launch("stop")
        self.assertEqual(call.call_args.args[0][-1], "stop")

    def backup(self, content=b"H:2,block:9", running="abc", codes=None):
        """Run backup with a fake Docker. The fake cp writes content."""
        done = []

        def call(command, **_):
            # Compose refuses to start without the real keys, so start must name the container.
            direct = command[:2] == ["docker", "start"]
            action = "start" if direct else command[command.index("compose.trip.yaml") + 1]
            done.append(action)
            if action == "start":
                self.assertEqual(command, ["docker", "start", running])
            if action == "cp" and content is not None:
                self.assertEqual(command[-2], "api:/data/routepick.mv.db")
                (self.root / command[-1]).write_bytes(content)
            return (codes or {}).get(action, 0)

        out = StringIO()
        with patch.object(trip, "BACKUPS", self.root / "backup"), \
                patch("sys.argv", ["trip.py", "backup"]), \
                patch("subprocess.call", side_effect=call), \
                patch("subprocess.check_output", return_value=running), \
                redirect_stdout(out), redirect_stderr(out):
            code = trip.main()
        return code, done, sorted((self.root / "backup").glob("*"))

    def test_backup_stops_copies_and_starts_again(self):
        code, done, files = self.backup()
        self.assertEqual((code, done), (0, ["stop", "cp", "start"]))
        self.assertEqual(len(files), 1)
        self.assertRegex(files[0].name, r"^trip-\d{8}-\d{6}\.mv\.db$")

    def test_backup_leaves_a_stopped_server_stopped(self):
        self.assertEqual(self.backup(running="")[:2], (0, ["cp"]))

    def test_failed_backup_starts_the_server_and_leaves_no_file(self):
        for options in (dict(codes={"cp": 1}), dict(content=b""), dict(content=b"not a database"), dict(content=None)):
            code, done, files = self.backup(**options)
            self.assertEqual(code, 2, options)
            self.assertEqual(done, ["stop", "cp", "start"])
            self.assertEqual(files, [])

    def test_backup_reports_a_server_that_did_not_start(self):
        code, _, files = self.backup(codes={"start": 1})
        self.assertEqual((code, len(files)), (2, 1))

    def test_automatic_backups_land_beside_the_manual_ones(self):
        compose = (Path(__file__).resolve().parent.parent / "compose.trip.yaml").read_text(encoding="utf-8")
        # The volume itself is not a backup: a copy inside it is lost with it.
        self.assertIn(f"- ../{trip.BACKUPS.name}:/backup", compose)
        self.assertIn("APP_BACKUPFOLDER: /backup", compose)

    def test_tunnel_refuses_without_mails(self):
        for text in (None, "", "# nobody yet\n"):
            if text is not None:
                self.mails(text)
            code, call, _ = self.launch("tunnel")
            self.assertEqual(code, 2)
            call.assert_not_called()

    def test_tunnel_refuses_wildcards_and_broken_lines(self):
        for line in ("*@example.com", "*", "a@example.com,b@example.com", "--url", "not-a-mail"):
            self.mails("ok@example.com\n" + line + "\n")
            code, call, out = self.launch("tunnel")
            self.assertEqual(code, 2, line)
            call.assert_not_called()
            self.assertIn("line 2", out)

    def test_tunnel_refuses_when_the_server_is_down(self):
        self.mails("a@example.com\n")
        code, call, _ = self.launch("tunnel", ready=False)
        self.assertEqual(code, 2)
        call.assert_not_called()

    def test_tunnel_allows_only_listed_mails(self):
        self.mails("# trip\na@example.com\n\nb@example.com\n")
        code, call, out = self.launch("tunnel")
        self.assertEqual(code, 0)
        self.assertEqual(call.call_args.args[0], [
            "cloudflared", "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:5175",
            "--allowed-mail", "a@example.com", "--allowed-mail", "b@example.com"])
        self.assertNotIn("a@example.com", out)


if __name__ == "__main__":
    unittest.main()
