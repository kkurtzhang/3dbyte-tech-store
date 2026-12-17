import copy
import json
from pathlib import Path
import unittest

from test_stripe_webhook_delta import StripeWebhookModels
from verify import Reject
from verify_stripe_api_egress import APP_NET, EGRESS_NET, SERVICE as RELAY, SOURCE
from verify_transactional import REDIS_BASE, REDIS_QUEUE, verify_transactional


class Transactional(unittest.TestCase):
    def setUp(self):
        widget = StripeWebhookModels()
        widget.setUp()
        self.repo = Path(widget.directory)
        self.receipt = widget.inventory
        self.sandbox = widget.baseline
        self.sandbox["services"]["medusa"]["environment"].update(
            COMMERCE_PREVIEW_HEALTH_ONLY="false", MEDUSA_WORKER_MODE="server", REDIS_URL="redis://redis:6379/0")
        self.sandbox["services"]["redis"] = {"command": REDIS_BASE.copy(), "networks": {"preview_state": {}}}
        self.egress = copy.deepcopy(self.sandbox)
        source = json.loads(Path(__file__).with_name("stripe-api-egress.json").read_text())
        self.egress["networks"].update(source["networks"])
        self.egress["services"]["medusa"]["networks"][APP_NET] = {}
        for key in (APP_NET, EGRESS_NET):
            self.egress["networks"][key]["name"] = self.sandbox["name"] + "_" + key
        self.egress["services"][RELAY] = relay = source["services"][RELAY]
        relay["environment"]["PREVIEW_STRIPE_API_RESOLVER"] = "10.64.0.1"
        relay["image"] = "node:22.22.1-alpine@sha256:" + "a" * 64
        relay["volumes"][0]["source"] = str(self.repo / SOURCE)
        self.complete = copy.deepcopy(self.egress)
        self.complete["services"]["medusa"]["environment"].update(
            MEDUSA_WORKER_MODE="shared", COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS="true")
        self.complete["services"]["redis"]["command"] = REDIS_QUEUE.copy()
        self.complete["services"]["stripe-ingress"] = widget.gateway
        self.complete["secrets"] = widget.webhook["secrets"]

    def test_valid_model(self):
        verify_transactional(self.sandbox, self.egress, self.complete, self.receipt, self.repo)

    def test_missing_gateway_ephemeral_worker_or_shared_state_rejected(self):
        for change in (
            lambda m: m["services"].pop("stripe-ingress"),
            lambda m: m["services"]["medusa"]["environment"].update(MEDUSA_WORKER_MODE="server"),
            lambda m: m["services"]["medusa"]["environment"].update(REDIS_URL="redis://staging:6379"),
            lambda m: m["services"]["redis"].update(command=REDIS_BASE.copy()),
            lambda m: m["services"]["medusa"]["environment"].update(ORDER_EMAILS_ENABLED="true"),
            lambda m: m["services"][RELAY]["networks"].update(preview_ingress={}),
        ):
            candidate = copy.deepcopy(self.complete)
            change(candidate)
            with self.assertRaises(Reject):
                verify_transactional(self.sandbox, self.egress, candidate, self.receipt, self.repo)


if __name__ == "__main__":
    unittest.main()
