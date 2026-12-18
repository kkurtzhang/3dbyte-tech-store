import copy
import json
from pathlib import Path
import unittest

from verify import Reject
from verify_sandbox import check_sandbox_delta


class SandboxTest(unittest.TestCase):
    def setUp(self):
        overlay = json.loads(Path(__file__).with_name("sandbox-payments.json").read_text())["services"]
        self.review = {"name": "isolated-preview",
                       "services": {"storefront": {"environment": {"NEXT_PUBLIC_STRIPE_KEY": ""},
                                                  "build": {"args": {"NEXT_PUBLIC_STRIPE_KEY": ""}}},
                                    "medusa": {"environment": {"COMMERCE_PREVIEW_HEALTH_ONLY": "true"}},
                                    "cms": {"environment": {}}},
                       "networks": {"preview_apps": {"internal": True}}, "volumes": {}}
        self.sandbox = copy.deepcopy(self.review)
        values = {"NEXT_PUBLIC_STRIPE_KEY": "pk_test_" + "x" * 32,
                  "STRIPE_SECRET_KEY": "rk_test_" + "y" * 32,
                  "STRIPE_WEBHOOK_SECRET": "whsec_" + "z" * 32}

        def resolved(env):
            return {key: values[key] if value.startswith("${") else value for key, value in env.items()}

        front = self.sandbox["services"]["storefront"]
        backend = self.sandbox["services"]["medusa"]["environment"]
        front["environment"].update(resolved(overlay["storefront"]["environment"]))
        front["build"]["args"].update(resolved(overlay["storefront"]["build"]["args"]))
        backend.update(resolved(overlay["medusa"]["environment"]))

    def test_verified_delta_does_not_mutate_the_model(self):
        original = copy.deepcopy(self.sandbox)
        check_sandbox_delta(self.review, self.sandbox)
        self.assertEqual(original, self.sandbox)

    def test_live_partial_mismatch_or_added_scope_are_denied(self):
        for mutate in (
            lambda r: r["services"]["medusa"]["environment"].update(STRIPE_SECRET_KEY="sk_live_" + "m" * 32),
            lambda r: r["services"]["medusa"]["environment"].pop("STRIPE_WEBHOOK_SECRET"),
            lambda r: r["services"]["medusa"]["environment"].pop("COMMERCE_PREVIEW_STRIPE_SANDBOX"),
            lambda r: r["services"]["medusa"]["environment"].update(MEDUSA_WORKER_MODE="worker"),
            lambda r: r["services"]["storefront"]["environment"].update(STRIPE_SECRET_KEY="rk_test_" + "m" * 32),
            lambda r: r["services"]["storefront"]["build"]["args"].update(NEXT_PUBLIC_STRIPE_KEY="pk_test_" + "m" * 32),
            lambda r: r["services"]["storefront"]["build"]["args"].update(STRIPE_WEBHOOK_SECRET="whsec_" + "m" * 32),
            lambda r: r["services"]["storefront"]["environment"].update(COMMERCE_PREVIEW_REVIEW_INGRESS="false"),
            lambda r: r["services"].update(stripe_ingress={"ports": ["8091"]}),
            lambda r: r["networks"]["preview_apps"].update(internal=False),
        ):
            modified = copy.deepcopy(self.sandbox)
            mutate(modified)
            with self.assertRaises(Reject):
                check_sandbox_delta(self.review, modified)

    def test_provider_off_entrypoint_has_no_payment_overlay(self):
        entry = Path(__file__).resolve().parents[3] / "docker-compose.commerce-preview-review.yml"
        self.assertNotIn("sandbox-payments", entry.read_text())


if __name__ == "__main__":
    unittest.main()
