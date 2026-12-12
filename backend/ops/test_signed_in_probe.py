import base64
import json
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import signed_in_probe as probe
import network_watch


class SignedIn(unittest.TestCase):
    def setUp(self):
        self.app = "tidex"
        self.suffix = "a" * 24
        address, tag = probe.account(self.app, self.suffix)
        self.user = {"id": "user_fixture", "email_addresses": [{"email_address": address}],
                     "external_id": tag, "private_metadata": {"monitor": tag}}
        self.state = {"user": self.user["id"], "suffix": self.suffix}

    def test_unbound_users_and_role_changes_rejected(self):
        self.assertEqual(probe.check_user(self.app, self.suffix, self.user), self.user["id"])
        for change in [{"public_metadata": {"admin": True}}, {"password_enabled": True},
                       {"private_metadata": {}}, {"email_addresses": []}, {"locked": True},
                       {"passkeys": [{}]}, {"external_id": "another"}]:
            with self.assertRaises(probe.Failure):
                probe.check_user(self.app, self.suffix, self.user | change)
        with self.assertRaises(probe.Failure):
            probe.check_user("paeonia", self.suffix, self.user)

    @patch("signed_in_probe.request")
    def test_provision_refuses_existing_account(self, request):
        request.return_value = [self.user]
        with self.assertRaises(probe.Failure):
            probe.provision(self.app, "fake")
        self.assertEqual(request.call_count, 1)

    @patch("signed_in_probe.request")
    def test_only_single_owning_session_can_be_used(self, request):
        active = {"status": "active", "user_id": self.user["id"], "id": "sess_active"}
        request.side_effect = [self.user, [active]]
        self.assertEqual(probe.active_session(self.app, "fake", self.state, None), "sess_active")
        self.assertEqual(request.call_count, 2)
        for sessions in [[active, active], [active | {"user_id": "other"}], [active | {"status": "revoked"}]]:
            request.side_effect = [self.user, sessions]
            with self.assertRaises(probe.Failure):
                probe.active_session(self.app, "fake", self.state, None)

    @patch("signed_in_probe.request")
    def test_renewal_persists_only_identity_and_cooldown(self, request):
        request.side_effect = [self.user, [], {"token": "temporary-ticket"},
                               {"response": {"status": "complete", "created_session_id": "sess_new"}}]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "fixture.json"
            self.assertEqual(probe.active_session(self.app, "fake", self.state, path), "sess_new")
            binding = json.loads(path.read_text())
            self.assertEqual(set(binding), {"suffix", "user", "last_sign_in"})
            self.assertEqual(binding["user"], self.user["id"])
            self.assertEqual(binding["suffix"], self.suffix)
            self.assertIsInstance(binding["last_sign_in"], int)
        ticket, redemption = request.call_args_list[-2:]
        self.assertEqual(ticket.args[2], {"user_id": self.user["id"], "expires_in_seconds": 60})
        self.assertEqual(redemption.args[2], {"strategy": "ticket", "ticket": "temporary-ticket"})
        self.assertEqual(len(redemption.args), 3)

    @patch("signed_in_probe.request")
    def test_sign_in_is_rate_limited(self, request):
        request.side_effect = [self.user, []]
        self.state["last_sign_in"] = int(time.time()) - 30
        with self.assertRaisesRegex(probe.Failure, "cooldown"):
            probe.active_session(self.app, "fake", self.state, None)
        self.assertEqual(request.call_count, 2)

    def test_claims_must_match_before_transmission(self):
        claims = {"sub": self.user["id"], "iss": "https://clerk.tidex.no", "aud": "convex", "exp": int(time.time()) + 60}
        def validate(payload):
            encoded = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
            probe.verify_claims("fake." + encoded + ".test", self.app, self.user["id"])
        validate(claims)
        for change in [{"sub": "someone_else"}, {"iss": "https://clerk.paeonia.no"}, {"exp": 1},
                       {"aud": "other"}, {"org_role": "org:admin"}]:
            with self.assertRaises(probe.Failure):
                validate(claims | change)

    @patch("signed_in_probe.request")
    def test_query_requires_false_anonymous_and_true_signed_in(self, request):
        for token in [None, "fake"]:
            request.return_value = {"status": "success", "value": bool(token)}
            probe.query("https://example.com", token)
            self.assertEqual(request.call_args.args[2]["path"], "monitoring:authenticated")
            for value in [not token, 1, None, "true"]:
                request.return_value["value"] = value
                with self.assertRaises(probe.Failure):
                    probe.query("https://example.com", token)

    @patch("signed_in_probe.subprocess.run")
    def test_unprivileged_sdk_gets_jwt_on_stdin_only(self, run):
        token = "private-fixture-token"
        run.return_value = subprocess.CompletedProcess([], 0, b"authenticated")
        probe.subscribe("https://example.com", token, self.app)
        args, kwargs = run.call_args
        self.assertNotIn(token, str(args))
        self.assertEqual(json.loads(kwargs["input"])["jwt"], token)
        self.assertEqual(json.loads(kwargs["input"])["path"], "monitoring:authenticated")
        self.assertEqual(kwargs["user"], "nobody")
        self.assertEqual(kwargs["extra_groups"], [])
        self.assertEqual(kwargs["env"], {})
        run.return_value = subprocess.CompletedProcess([], 0, b"")
        with self.assertRaises(probe.Failure):
            probe.subscribe("https://example.com", token, self.app)

    @patch("network_watch.subprocess.run", side_effect=subprocess.TimeoutExpired("test", 22))
    def test_auth_timeout_becomes_one_probe_failure(self, _):
        self.assertEqual(network_watch.signed_in(self.app), "tidex signed-in query and subscription")


if __name__ == "__main__":
    unittest.main()
