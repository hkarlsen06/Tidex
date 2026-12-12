"""Private incident editor. Only tailscaled can reach the protected Unix socket."""
from http.server import BaseHTTPRequestHandler
import json
import os
from pathlib import Path
from socketserver import UnixStreamServer
import sqlite3
import sys
import time
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from status_snapshot import INCIDENTS, PRODUCTS, notices

STAGES = {"investigating", "identified", "monitoring", "resolved", "maintenance"}
ASSETS = {"/": ("index.html", "text/html"), "/editor.js": ("editor.js", "text/javascript"),
          "/editor.css": ("editor.css", "text/css")}


def field(body, key, limit):
    value = body[key]
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
        raise ValueError(key)
    if any(ord(ch) < 32 and ch not in "\r\t\n" for ch in value):
        raise ValueError(key)
    value.encode("utf-8")
    return value.strip()


def create(path):
    with sqlite3.connect(path) as db:
        db.execute("""CREATE TABLE IF NOT EXISTS updates (
            id INTEGER PRIMARY KEY, product TEXT NOT NULL, incident TEXT NOT NULL,
            title TEXT NOT NULL, stage TEXT NOT NULL, message TEXT NOT NULL,
            stamp INTEGER NOT NULL)""")


def append(path, body):
    product = field(body, "product", 20)
    stage = field(body, "stage", 20)
    uid = str(UUID(field(body, "id", 36)))
    message = field(body, "message", 4000)
    if product not in PRODUCTS or stage not in STAGES:
        raise ValueError("invalid product or stage")
    with sqlite3.connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        prior = db.execute("SELECT product,title,stage FROM updates WHERE incident=? ORDER BY id DESC", (uid,)).fetchall()
        if body["version"] != len(prior):
            raise ValueError("outdated version")
        if prior:
            app, title, last = prior[0]
            if app != product or last == "resolved":
                raise ValueError("unavailable incident")
        else:
            if stage == "resolved":
                raise ValueError("publish an incident before resolving it")
            title = field(body, "title", 140)
        db.execute("INSERT INTO updates(product,incident,title,stage,message,stamp) VALUES(?,?,?,?,?,?)",
                   (product, uid, title, stage, message, int(time.time())))


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def log_message(self, *args):
        pass

    def respond(self, status, body=b"", content_type="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def owner(self):
        return (self.headers.get_all("Host") == ["localhost"] and
                self.headers.get_all("X-Forwarded-Host") == [self.server.host] and
                self.headers.get_all("Tailscale-User-Login") == [self.server.owner])

    def do_GET(self):
        if not self.owner():
            return self.respond(403)
        if self.path == "/api":
            data = {slug: notices(INCIDENTS, slug) for slug in PRODUCTS}
            return self.respond(200, json.dumps(data).encode(), "application/json")
        if self.path in ASSETS:
            name, mime = ASSETS[self.path]
            return self.respond(200, (ROOT / "operator" / name).read_bytes(), mime)
        self.respond(404)

    def do_POST(self):
        if not self.owner() or self.headers.get_all("Origin") != ["https://" + self.server.host]:
            return self.respond(403)
        if self.path != "/api" or self.headers.get_content_type() != "application/json":
            return self.respond(400)
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= 32768:
                raise ValueError("invalid size")
            append(INCIDENTS, json.loads(self.rfile.read(size)))
        except (ValueError, KeyError, TypeError, RecursionError):
            return self.respond(400)
        self.respond(201)


if __name__ == "__main__":
    create(INCIDENTS)
    socket = Path("/run/uptime-publisher/http.sock")
    socket.unlink(missing_ok=True)
    owner = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "owner").read_text().strip()
    if not owner:
        sys.exit("Set the owner login before running the publisher")
    with UnixStreamServer(str(socket), Handler) as server:
        server.owner = owner
        server.host = os.environ["STATUS_HOST"]
        server.serve_forever()
