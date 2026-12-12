#!/usr/bin/env python3
"""Render host-specific public routes from the service catalog."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def render(upstream, address, asset_root, bind="0.0.0.0"):
    services = json.loads((ROOT / "services.json").read_text())
    routes = []
    for service in services:
        slug, domain = service["slug"], service["domain"]
        public = slug in {"paeonia", "tidex"}
        page = f"""
        @page path / /status/{slug} /status/{slug}/
        handle @page {{
            header Cache-Control "no-cache"
            header Content-Security-Policy "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
            rewrite * /{slug}/index.html
            root * {asset_root}/status
            file_server
        }}
        @bundle path /status.js /status.css
        handle @bundle {{
            header Cache-Control "no-cache"
            root * {asset_root}/status
            file_server
        }}
        @snapshot path /availability.json
        handle @snapshot {{
            header Cache-Control "no-store"
            rewrite * /{slug}/data.json
            root * {asset_root}/status
            file_server
        }}
        @feed path /status/{slug}/rss
        handle @feed {{
            header Cache-Control "no-cache"
            header Content-Type "application/rss+xml; charset=utf-8"
            rewrite * /{slug}/feed.xml
            root * {asset_root}/status
            file_server
        }}""" if public else f"""
        @root path /
        handle @root {{
            rewrite * /status/{slug}
            reverse_proxy {upstream} {{
                header_up Host {domain}
                header_up X-Forwarded-Host {domain}
            }}
        }}"""
        routes.append(f"""
    @{slug} host {domain}
    handle @{slug} {{
        @collapsed {{
            path / /status/{slug}
            query collapse=*
        }}
        redir @collapsed / 302
        @brand path /brand/{service["logo"]} /brand/plex-sans.woff2 /brand/OFL.txt
        handle @brand {{
            uri strip_prefix /brand
            root * {asset_root}
            file_server
        }}
        {page}
        @public path /status/{slug} /status/{slug}/rss /api/entry-page /api/status-page/{slug} /api/status-page/{slug}/manifest.json /api/status-page/{slug}/incident-history /api/status-page/heartbeat/{slug} /assets/* /icon.svg /favicon.ico
        handle @public {{
            reverse_proxy {upstream} {{
                header_up Host {domain}
                header_up X-Forwarded-Host {domain}
            }}
        }}
        respond "Not found" 404
    }}""")
    return """{
    admin off
    auto_https off
    persist_config off
}
""" + f"""{address} {{
    bind {bind}
    route {{
    header {{
        X-Content-Type-Options nosniff
        Referrer-Policy strict-origin-when-cross-origin
        X-Frame-Options DENY
        -Server
    }}
    @write not method GET HEAD
    respond @write "Method not allowed" 405
    @ambiguous expression `{{http.request.orig_uri}}.matches('.*(%|\\\\\\\\|\\\\.\\\\.).*')`
    respond @ambiguous "Not found" 404
""" + "\n".join(routes) + "\n    respond \"Not found\" 404\n    }\n}\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", default="kuma:3001")
    parser.add_argument("--address", default="http://:8090")
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument("--assets", default="/srv/brand")
    parser.add_argument("--output", type=Path, default=ROOT / "Caddyfile")
    args = parser.parse_args()
    args.output.write_text(render(args.upstream, args.address, args.assets, args.bind))
