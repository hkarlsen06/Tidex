#!/usr/bin/env python3
"""Check Clerk and Convex as one dedicated, unprivileged identity per app."""
import base64
import fcntl
import json
import os
from pathlib import Path
import re
import resource
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ORIGINS = {"tidex": (3220, "convex.tidex.no"), "paeonia": (3210, "api.paeonia.no")}
STATE = Path("/var/lib/backend-watchdog")
CLERK = "https://api.clerk.com/v1"
QUERY = "monitoring:authenticated"


class Failure(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def request(stage, url, data=None, authorization=None, form=False):
    headers = {"User-Agent": "Network-Health/1.0"}
    if authorization:
        headers["Authorization"] = authorization
    body = None
    if data is not None:
        if form:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
            body = urllib.parse.urlencode(data).encode()
        else:
            headers["Content-Type"] = "application/json"
            body = json.dumps(data).encode()
    req = urllib.request.Request(url, headers=headers, data=body)
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open(req, timeout=4) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        # Error messages can contain credentials. Output only a validated machine-readable code.
        try:
            code = json.load(error)["errors"][0]["code"]
            if not re.fullmatch("[a-z_]{1,72}", code):
                code = "unknown"
        except (ValueError, TypeError, KeyError, IndexError):
            code = "unknown"
        raise Failure(f"{stage} HTTP {error.code} {code}") from None
    except (OSError, ValueError):
        raise Failure(f"{stage} transport or JSON") from None


def key_for(app):
    admin = Path(f"/srv/{app}/convex/admin-key").read_text().strip()
    config = request("local configuration", f"http://127.0.0.1:{ORIGINS[app][0]}/api/query",
                     {"path": "_system/cli/queryEnvironmentVariables", "format": "json", "args": {}},
                     "Convex " + admin)
    settings = {v["name"]: v["value"] for v in config["value"] if v["name"].startswith("CLERK_")}
    secret = settings["CLERK_SECRET_KEY"]
    if not secret.startswith("sk_live_") or settings["CLERK_JWT_ISSUER_DOMAIN"] != f"https://clerk.{app}.no":
        raise Failure("unexpected Clerk instance")
    return "Bearer " + secret


def account(app, suffix):
    if not re.fullmatch("[a-f0-9]{24}", suffix):
        raise Failure("invalid fixture binding")
    return f"network-monitor-{app}-{suffix}@example.com", f"network-watchdog-{app}-v1"


def check_user(app, suffix, user):
    address, tag = account(app, suffix)
    if (user.get("external_id") != tag or user.get("private_metadata") != {"monitor": tag}
            or user.get("public_metadata") or user.get("unsafe_metadata") or user.get("phone_numbers")
            or user.get("external_accounts") or user.get("password_enabled") or user.get("banned")
            or user.get("enterprise_accounts") or user.get("passkeys") or user.get("web3_wallets")
            or user.get("locked") or user.get("two_factor_enabled")
            or [x["email_address"] for x in user["email_addresses"]] != [address]
            or not re.fullmatch(r"user_[0-9a-zA-Z]+", user["id"])):
        raise Failure("account does not match dedicated fixture")
    return user["id"]


def provision(app, auth):
    suffix = secrets.token_hex(12)
    address, tag = account(app, suffix)
    for field, value in (("external_id", tag), ("email_address", address)):
        params = urllib.parse.urlencode({field: value, "limit": "1"})
        if request("fixture lookup", CLERK + "/users?" + params, authorization=auth):
            raise Failure("fixture already exists, restore its binding")
    user = request("create fixture", CLERK + "/users", {
        "email_address": [address], "external_id": tag,
        "private_metadata": {"monitor": tag}, "skip_password_requirement": True,
    }, auth)
    return {"suffix": suffix, "user": check_user(app, suffix, user)}


def save(path, state):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    os.replace(tmp, path)


def active_session(app, auth, state, path):
    user_id = state["user"]
    if not re.fullmatch(r"user_[0-9a-zA-Z]+", user_id):
        raise Failure("invalid fixture ID")
    user = request("verify fixture", CLERK + "/users/" + user_id, authorization=auth)
    if check_user(app, state["suffix"], user) != user_id:
        raise Failure("fixture changed")
    params = urllib.parse.urlencode({"user_id": user_id, "status": "active", "limit": 2})
    sessions = request("session lookup", CLERK + "/sessions?" + params, authorization=auth)
    if len(sessions) > 1:
        raise Failure("ambiguous monitor sessions")
    if sessions:
        session = sessions[0]
        if session["status"] != "active" or session["user_id"] != user_id or session.get("last_active_organization_id"):
            raise Failure("invalid monitor session")
        return session["id"]
    if time.time() - state.get("last_sign_in", 0) < 900:
        raise Failure("session creation cooldown")
    state["last_sign_in"] = int(time.time())
    save(path, state)
    ticket = request("issue ticket", CLERK + "/sign_in_tokens", {"user_id": user_id, "expires_in_seconds": 60}, auth)
    response = request("redeem ticket", f"https://clerk.{app}.no/v1/client/sign_ins?_is_native=true",
                       {"strategy": "ticket", "ticket": ticket["token"]}, form=True)
    result = response["response"]
    if result["status"] != "complete" or not result.get("created_session_id"):
        raise Failure("sign-in did not complete")
    return result["created_session_id"]


def verify_claims(token, app, user_id):
    part = token.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    if (claims["sub"] != user_id or claims["iss"] != f"https://clerk.{app}.no" or
            any(claims.get(k) for k in ("org_id", "org_role", "role", "roles", "o", "act", "permissions", "isAdmin", "admin")) or
            claims.get("aud") not in ("convex", ["convex"]) or claims["exp"] <= time.time() + 5):
        raise Failure("Clerk token lacks expected identity, issuer, audience or lifetime")


def issue(app, auth, state, path):
    session = active_session(app, auth, state, path)
    if not re.fullmatch(r"sess_[a-zA-Z0-9]+", session):
        raise Failure("invalid session ID")
    suffix = "/convex" if app == "paeonia" else ""
    token = request("issue JWT", CLERK + f"/sessions/{session}/tokens" + suffix, {}, auth)["jwt"]
    verify_claims(token, app, state["user"])
    return token


def query(origin, token):
    result = request("query", origin + "/api/query", {"path": QUERY, "args": {}, "format": "json"},
                     "Bearer " + token if token else None)
    if result.get("status") != "success" or result.get("value") is not bool(token):
        raise Failure("query returned incorrect authentication state")


def subscribe(origin, token, app):
    # Use the application SDK without giving its process root access or any admin credentials.
    script = Path(__file__).with_suffix(".cjs").read_text()
    result = subprocess.run(["/usr/bin/node", "-e", script], cwd="/", env={},
                            user="nobody", group="nogroup", extra_groups=[],
                            input=json.dumps({"app": app, "jwt": token, "url": origin, "path": QUERY}).encode(),
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=7)
    if result.returncode or result.stdout != b"authenticated":
        raise Failure("signed subscription did not authenticate")


def run(app, mode):
    path = STATE / f"{app}-monitor.json"
    auth = key_for(app)
    if not path.exists():
        if mode != "provision":
            raise Failure("missing fixture binding")
        save(path, provision(app, auth))
        print(f"{app} dedicated fixture bound")
    state = json.loads(path.read_text())
    if mode == "provision":
        return
    token = issue(app, auth, state, path)
    print(f"{app} monitor JWT checked")
    if mode == "token":
        return
    origin = "https://" + ORIGINS[app][1]
    query(origin, None)
    query(origin, token)
    subscribe(origin, token, app)
    print(f"{app} real query and subscription authenticated")


if __name__ == "__main__":
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    app, mode = sys.argv[1:]
    if app not in ORIGINS or mode not in ("provision", "token", "check"):
        sys.exit(2)
    try:
        with (STATE / f"{app}-probe.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            run(app, mode)
    except Failure as error:
        sys.exit(f"{app} {error}")
    except Exception as error:
        sys.exit(f"{app} {type(error).__name__}")
