#!/usr/bin/env python3
"""Check production Convex, Clerk and saved calendar addresses without real sessions."""

import json
import urllib.error
import urllib.request


def request(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "Tidex healthcheck", **(headers or {})})
    try:
        response = urllib.request.urlopen(req, timeout=15)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.read(), response.headers


def convex():
    status, body, _ = request("https://convex.tidex.no/version")
    assert status == 200 and body.strip(), f"Convex API returned HTTP {status}"
    status, body, headers = request("https://actions.tidex.no/health")
    assert status == 200 and json.loads(body) == {"ok": True}, f"Convex HTTP/database health failed with HTTP {status}"
    assert "no-store" in headers.get("Cache-Control", ""), "Convex health response permits caching"


def clerk():
    status, body, _ = request("https://clerk.tidex.no/v1/environment?_is_native=true")
    assert status == 200, f"Clerk configuration returned HTTP {status}"
    settings = json.loads(body)["user_settings"]
    email = settings["attributes"]["email_address"]
    assert email["enabled"] and not email["required"] and email["verify_at_sign_up"], "Clerk email requirements changed"
    for provider in ("oauth_apple", "oauth_google"):
        assert settings["social"][provider]["enabled"] and settings["social"][provider]["authenticatable"], f"Clerk {provider} sign-in disabled"


def calendars():
    for host in ("actions.tidex.no", "api.tidex.no", "identity.tidex.no"):
        prefix = "" if host == "actions.tidex.no" else "/functions/v1"
        status, _, headers = request(f"https://{host}{prefix}/calendar-feed/healthcheck-invalid-token.ics")
        assert status == 404 and headers.get("x-calendar-feed-request-id"), f"{host} did not reach the Convex calendar handler, HTTP {status}"


def main():
    failed = False
    for check in (convex, clerk, calendars):
        try:
            check()
        except (AssertionError, OSError, ValueError, KeyError, TypeError) as error:
            print(f"tidex {check.__name__}: {error}")
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
