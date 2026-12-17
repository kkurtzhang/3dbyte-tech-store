import copy
import json
from pathlib import Path
import unittest

from verify import Reject
from verify_stripe_webhook import check_webhook_delta


class StripeWebhookModels(unittest.TestCase):
    def setUp(self):
        self.directory = "/artifacts/synthetic-checked-out-fixture"
        self.name = "isolated-synthetic-raw-app"
        self.image = "node:22.22.1-alpine@sha256:" + "a" * 64
        self.inventory = {
            "dedicated_preview_uuid": self.name, "observed_raw_checkout_directory": self.directory,
            "approved_gateway_image": self.image,
        }
        self.baseline = {
            "name": self.name,
            "networks": {
                key: {"name": self.name + "_" + key, "driver": "bridge", "internal": True}
                for key in ("preview_apps", "preview_state", "preview_ingress")
            },
            "services": {
                "medusa": {"networks": {"preview_apps": {}, "preview_state": {}},
                           "environment": {"COMMERCE_PREVIEW_HEALTH_ONLY": "true"}},
                "preview-connector": {"networks": {"preview_ingress": {}, "preview_connector_egress": {}}},
                "storefront": {"environment": {"NEXT_PUBLIC_STRIPE_KEY": ""}, "networks": {"preview_ingress": {}}},
            },
        }
        self.baseline["networks"]["preview_connector_egress"] = {
            "name": self.name + "_preview_connector_egress", "driver": "bridge", "internal": False,
        }
        overlay = json.loads(Path(__file__).with_name("stripe-webhook.json").read_text())
        self.gateway = copy.deepcopy(overlay["services"]["stripe-ingress"])
        self.gateway["image"] = self.image
        self.gateway["networks"] = dict.fromkeys(self.gateway["networks"], {})
        self.gateway["depends_on"]["medusa"]["required"] = True
        self.gateway["volumes"][0]["source"] = self.directory + self.gateway["volumes"][0]["source"][1:]
        self.webhook = copy.deepcopy(self.baseline)
        self.webhook["services"]["stripe-ingress"] = self.gateway
        self.webhook["secrets"] = {
            "preview_stripe_webhook_signing": {
                "name": self.name + "_preview_stripe_webhook_signing",
                "file": "/private/" + self.name + "/stripe-sandbox-webhook.secret",
            }
        }

    def test_ordinary_optional_gateway_is_add_only(self):
        check_webhook_delta(self.baseline, self.webhook, self.inventory)

    def test_raw_label_inheritance_is_exact(self):
        labels = {"coolify.managed": "true", "coolify.applicationId": "isolated", "coolify.type": "application"}
        self.baseline["services"]["preview-connector"]["labels"] = labels
        self.webhook["services"]["preview-connector"]["labels"] = labels
        self.gateway["labels"] = labels.copy()
        check_webhook_delta(self.baseline, self.webhook, self.inventory)
        self.gateway["labels"]["traefik.enable"] = "true"
        with self.assertRaises(Reject):
            check_webhook_delta(self.baseline, self.webhook, self.inventory)

    def test_disallows_additional_routes_networks_ports_mounts_or_provider_changes(self):
        for mutate in (
            lambda r, g: g.update(ports=[{"target": 8091, "published": "8091"}]),
            lambda r, g: g.update(expose=["8091"]),
            lambda r, g: g["networks"].update(preview_state={}),
            lambda r, g: g["networks"].update(preview_connector_egress={}),
            lambda r, g: g["networks"].update(preview_apps={"aliases": ["medusa"]}),
            lambda r, g: g.update(environment={"TEST_UNAPPROVED_SETTING": "x"}),
            lambda r, g: g.update(secrets=["unapproved"]),
            lambda r, g: g.update(profiles=[]),
            lambda r, g: g.update(image="node:22.22.1-alpine"),
            lambda r, g: g["volumes"][0].update(source="/host/unreviewed.cjs"),
            lambda r, g: g["volumes"][0]["bind"].update(create_host_path=True),
            lambda r, g: g.update(command=["node", "unexpected.cjs"]),
            lambda r, g: g.update(command=["node", "/opt/stripe-ingress.cjs"]),
            lambda r, g: r["secrets"]["preview_stripe_webhook_signing"].update(file="/shared/stripe-sandbox-webhook.secret"),
            lambda r, g: r["secrets"]["preview_stripe_webhook_signing"].update(extra="synthetic unapproved"),
            lambda r, g: r["services"]["medusa"]["environment"].update(COMMERCE_PREVIEW_HEALTH_ONLY="false"),
            lambda r, g: r["services"]["preview-connector"]["networks"].update(preview_apps={}),
            lambda r, g: r["networks"]["preview_ingress"].update(external=True),
        ):
            configured = copy.deepcopy(self.webhook)
            mutate(configured, configured["services"]["stripe-ingress"])
            with self.assertRaises(Reject):
                check_webhook_delta(self.baseline, configured, self.inventory)

    def test_already_unsafe_baseline_is_rejected_for_gateway_edges(self):
        self.baseline["networks"]["preview_apps"]["internal"] = False
        self.webhook["networks"]["preview_apps"]["internal"] = False
        with self.assertRaises(Reject):
            check_webhook_delta(self.baseline, self.webhook, self.inventory)


if __name__ == "__main__":
    unittest.main()
