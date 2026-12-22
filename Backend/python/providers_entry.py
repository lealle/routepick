"""Start the real AI service only in the explicit provider stack."""
import os
from pathlib import Path
import secrets
import sys


def main():
    import uvicorn
    for name in ("GEMINI_API_KEY", "SERPAPI_KEY", "GOOGLE_MAPS_API_KEY"):
        value = (Path("/run/secrets") / name).read_text(encoding="utf-8").strip()
        if not value:
            raise SystemExit(f"Missing {name}")
        os.environ[name] = value
    path = Path("/internal/key")
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    os.environ["INTERNAL_API_KEY"] = path.read_text().strip()
    os.environ["AI_ALLOW_NO_KEY"] = "false"
    # The legacy generator prints request data and provider exception details.
    # Keep those diagnostics out of the local Docker log.
    with open(os.devnull, "w") as sink:
        sys.stdout = sink
        uvicorn.run("server:app", host="0.0.0.0", port=8000, access_log=False, log_level="warning")


if __name__ == "__main__":
    main()
