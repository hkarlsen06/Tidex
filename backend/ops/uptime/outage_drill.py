"""Serve a disposable failed HTTP check on a private socket shared with the home watchdog."""
from http.server import BaseHTTPRequestHandler
import os
from pathlib import Path
import signal
from socketserver import UnixStreamServer
import time

RELAY = Path(__file__).resolve().parents[1] / "data/relay"
SOCKET = RELAY / "status-drill.sock"
FAULT = RELAY / "status-drill.fault"


class Health(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(3)

    def log_message(self, fmt, *args):
        print(fmt % args, flush=True)

    def do_GET(self):
        self.send_response(503 if FAULT.exists() else 200)
        self.send_header("Content-Length", "0")
        self.end_headers()


def stop(signum, frame):
    raise SystemExit


if __name__ == "__main__":
    os.umask(0o077)
    signal.signal(signal.SIGTERM, stop)
    with UnixStreamServer(str(SOCKET), Health) as server:
        server.timeout = 2
        try:
            FAULT.touch()
            deadline = time.monotonic() + 900
            while time.monotonic() < deadline:
                server.handle_request()
                if not FAULT.exists():
                    deadline = min(deadline, time.monotonic() + 180)
        finally:
            FAULT.unlink(missing_ok=True)
            SOCKET.unlink(missing_ok=True)
