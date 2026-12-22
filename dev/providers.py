"""Local opt-in launcher. No secret files, command-line keys or automatic startup."""
import argparse
import getpass
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
KEYS = ("GEMINI_API_KEY", "SERPAPI_KEY", "GOOGLE_MAPS_API_KEY", "VITE_GOOGLE_MAPS_API_KEY")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["check", "up", "down", "ps"])
    args = parser.parse_args()
    env = os.environ.copy()
    cli = ["docker", "compose", "--env-file", os.devnull, "-p", "routepick-providers",
           "-f", "compose.yaml", "-f", "compose.providers.yaml"]
    if args.action in ("down", "ps"):
        # Compose parses interpolation even for read and shutdown operations.
        env["VITE_GOOGLE_MAPS_API_KEY"] = "unused"
        return subprocess.call(cli + [args.action], cwd=ROOT, env=env)

    for name in KEYS:
        if not env.get(name, "").strip() and args.action == "up" and sys.stdin.isatty():
            env[name] = getpass.getpass(name + " (hidden): ").strip()
    missing = [name for name in KEYS if not env.get(name, "").strip()]
    if missing:
        print("Missing: " + ", ".join(missing))
        return 2
    if env["VITE_GOOGLE_MAPS_API_KEY"] in [env[k] for k in KEYS[:-1]]:
        print("Use a separate browser key.")
        return 2
    result = subprocess.call(cli + ["config", "--quiet"], cwd=ROOT, env=env)
    if result or args.action == "check":
        return result
    print("Live providers on 127.0.0.1:5174. Usage may incur costs.")
    return subprocess.call(cli + ["up", "-d", "--build", "--wait", "--wait-timeout", "240"],
                           cwd=ROOT, env=env)


if __name__ == "__main__":
    raise SystemExit(main())
