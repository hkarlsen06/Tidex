"""Run inside the relay image with networking disabled and a temporary writable /tmp."""
import json
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

import relay


def refresh(instance, payload):
    with patch.object(relay.subprocess, "run", return_value=SimpleNamespace(stdout=json.dumps(payload))):
        return instance.refresh_devices()


with tempfile.TemporaryDirectory() as tmp:
    app = relay.Relay({"recipient_user_id": relay.OWNER, "apns": {"APNS_BUNDLE_ID": "no.tidex.app"},
                       "refresh_command": []}, tmp, "/dev/null", client=object())
    snapshot = {"owner_id": relay.OWNER, "source": "convex", "exported_at": "2026-12-12T00:00:00Z",
                "devices": [{"token": "ab" * 32, "environment": "sandbox"}]}
    assert refresh(app, snapshot)
    last = (app.last_source_ok, app.meta("refresh_ok"))
    pulse = {"sync": [[1800000000, 1, 0]]}
    assert not refresh(app, {"devices_unavailable": True, "watchdog": pulse})
    assert json.loads(app.meta("watchdog")) == pulse
    assert last == (app.last_source_ok, app.meta("refresh_ok"))
    assert app.db.execute("SELECT count(*) FROM devices").fetchone()[0] == 1
    app.db.close()
print("The relay kept its previous device registration and received both checks.")
