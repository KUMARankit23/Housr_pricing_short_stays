"""
Start Camoufox as a Playwright server and print its websocket endpoint (ws://...).

Started by the Node collector (src/browser.js); you do not run this yourself. The one argument is
a JSON object of Camoufox launch options, e.g. {"headless": false}. Extra options can be given with
the CAMOUFOX_OPTIONS environment variable (JSON, merged over the defaults).
"""
import json
import os
import sys
import warnings

warnings.filterwarnings("ignore", category=FutureWarning)  # "Camoufox is now Camoucat" notice


def main() -> None:
    opts = json.loads(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].strip() else {}
    extra = os.environ.get("CAMOUFOX_OPTIONS", "").strip()
    if extra:
        opts.update(json.loads(extra))
    try:
        from camoufox.server import launch_server
    except ImportError:
        sys.stderr.write("camoufox is not installed for this Python. Run: python -m pip install -U camoufox && python -m camoufox fetch\n")
        sys.exit(3)
    print("Camoufox options: " + json.dumps({k: v for k, v in opts.items() if k in ("os", "geoip", "locale", "headless")}), flush=True)
    launch_server(**opts)  # prints "Websocket endpoint: ws://..." and serves until killed


if __name__ == "__main__":
    main()
