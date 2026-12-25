"""Trip server launcher: port 5175, its own database, opened to listed emails only."""
import argparse
from datetime import datetime
import getpass
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
URL = "http://127.0.0.1:5175"
GEMINI, MAPS, BROWSER = KEYS = ("GEMINI_API_KEY", "GOOGLE_MAPS_API_KEY", "VITE_GOOGLE_MAPS_API_KEY")
BACKUPS = ROOT.parent / "routepick-backup"
KEY_FILE = ".env.providers.local"
MAILS = ".env.trip.mails"
# One plain address per line. A wildcard such as *@gmail.com would let in anyone.
MAIL = re.compile(r"[A-Za-z0-9][\w.+-]*@[\w-]+(\.[\w-]+)+", re.ASCII)


def fail(message):
    print(message, file=sys.stderr)
    return 2


def read_lines(name):
    for number, line in enumerate((ROOT / name).read_text(encoding="utf-8-sig").splitlines(), 1):
        line = line.strip()
        if line and not line.startswith("#"):
            yield number, line


def load_keys(env):
    """Fill missing keys from the local file. Error messages never contain a value."""
    for number, line in read_lines(KEY_FILE):
        name, _, value = (part.strip() for part in line.partition("="))
        if name not in KEYS:
            raise ValueError(f"Invalid entry in {KEY_FILE} at line {number}.")
        if not env.get(name, "").strip():
            env[name] = value.strip("'\"")


def load_mails():
    mails = []
    for number, line in read_lines(MAILS):
        if not MAIL.fullmatch(line):
            raise ValueError(f"Invalid email in {MAILS} at line {number}. Write one address per line.")
        mails.append(line)
    if not mails:
        raise ValueError(f"No email in {MAILS}. The tunnel stays closed.")
    return mails


def server_ready():
    try:
        with urlopen(URL, timeout=5) as page:
            return b'id="root"' in page.read()
    except OSError:
        return False


def find_cloudflared():
    # A terminal opened before the installation does not have it on PATH yet.
    installed = Path(os.environ.get("ProgramFiles(x86)", ""), "cloudflared", "cloudflared.exe")
    return shutil.which("cloudflared") or (str(installed) if installed.is_file() else None)


def tunnel():
    mails = load_mails()
    program = find_cloudflared()
    if not program:
        return fail("cloudflared is not installed.")
    if not server_ready():
        return fail(f"The trip server does not answer on {URL}. Run up first.")
    print(f"Opening the tunnel for {len(mails)} email(s). The address changes every time. Close with Ctrl+C.")
    # An automatic update would restart the tunnel under a new address.
    command = [program, "tunnel", "--no-autoupdate", "--url", URL]
    for mail in mails:
        command += ["--allowed-mail", mail]
    try:
        return subprocess.call(command, cwd=ROOT)
    except KeyboardInterrupt:
        return 0


def backup(cli, env):
    """Copy the database while the API is stopped. An open H2 file cannot be copied safely."""
    BACKUPS.mkdir(exist_ok=True)
    path = BACKUPS / f"trip-{datetime.now():%Y%m%d-%H%M%S}.mv.db"
    # Path relative to ROOT: Docker reads the colon in C:/ as a service name separator.
    target = os.path.relpath(path, ROOT)
    running = subprocess.check_output(cli + ["ps", "--status", "running", "-q", "api"], cwd=ROOT, env=env, text=True).strip()
    copied = started = False
    try:
        stopped = not running or subprocess.call(cli + ["stop", "api"], cwd=ROOT, env=env) == 0
        if stopped and subprocess.call(cli + ["cp", "api:/data/routepick.mv.db", target], cwd=ROOT, env=env) == 0:
            copied = path.is_file() and path.read_bytes()[:3] == b"H:2"
    finally:
        if not copied:
            path.unlink(missing_ok=True)
        # Not compose start: it needs the real keys again. The container still has them.
        started = not running or subprocess.call(["docker", "start", running], cwd=ROOT) == 0
    if copied:
        print(f"Saved {path} ({path.stat().st_size:,} bytes). It contains accounts. Do not share it.")
    if not started:
        return fail("The server did not start again. Run up.")
    return 0 if copied else fail("Backup failed. No file was saved.")


def compose(args):
    env = os.environ.copy()
    cli = ["docker", "compose", "--env-file", os.devnull, "-p", "routepick-trip",
           "-f", "compose.yaml", "-f", "compose.providers.yaml", "-f", "compose.trip.yaml"]
    if args.action in ("stop", "ps", "backup"):
        # Compose parses interpolation even for read and stop operations.
        env[BROWSER] = "unused"
        if args.action == "backup":
            return backup(cli, env)
        return subprocess.call(cli + [args.action], cwd=ROOT, env=env)

    if args.local_env:
        load_keys(env)
    if args.allow_shared_google_key and not env.get(BROWSER, "").strip():
        env[BROWSER] = env.get(MAPS, "")
    for name in KEYS:
        if not env.get(name, "").strip() and args.action == "up" and sys.stdin.isatty():
            env[name] = getpass.getpass(name + " (hidden): ").strip()
    missing = [name for name in KEYS if not env.get(name, "").strip()]
    if missing:
        return fail("Missing: " + ", ".join(missing))
    if env[BROWSER] == env[GEMINI]:
        return fail("Never use the Gemini key in the browser.")
    if env[BROWSER] == env[MAPS] and not args.allow_shared_google_key:
        return fail("Use a separate browser key.")
    result = subprocess.call(cli + ["config", "--quiet"], cwd=ROOT, env=env)
    if result or args.action == "check":
        return result
    print(f"Trip server on {URL}. Live providers: usage may incur costs.")
    return subprocess.call(cli + ["up", "-d", "--build", "--wait", "--wait-timeout", "420"], cwd=ROOT, env=env)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["check", "up", "stop", "ps", "backup", "tunnel"])
    parser.add_argument("--local-env", action="store_true", help=f"Fill missing keys from {KEY_FILE}.")
    parser.add_argument("--allow-shared-google-key", action="store_true",
                        help="Let the browser use the server Maps key. Everyone who can open the page can read it.")
    args = parser.parse_args()
    try:
        return tunnel() if args.action == "tunnel" else compose(args)
    except (OSError, UnicodeError) as error:
        return fail(f"Cannot read or run {getattr(error, 'filename', None) or 'a local file'}.")
    except ValueError as error:
        return fail(str(error))


if __name__ == "__main__":
    raise SystemExit(main())
