import copy
import json
from pathlib import Path
import unittest

from verify import Reject
from verify_stripe_api_egress import APP_NET, EGRESS_NET, SERVICE, SOURCE, check_egress_delta


class StripeEgress(unittest.TestCase):
    def setUp(self):
        self.repo = Path(__file__).resolve().parents[3]
        self.before = {"name": "fixture", "services": {"medusa": {"networks": {"preview_apps": None,
                        "preview_state": None}}, "storefront": {"networks": {"preview_apps": None}}},
                       "networks": {"preview_apps": {"internal": True}}}
        self.after = copy.deepcopy(self.before)
        overlay = json.loads(Path(__file__).with_name("stripe-api-egress.json").read_text())
        self.after["services"]["medusa"]["networks"][APP_NET] = None
        self.after["networks"].update(overlay["networks"])
        for name in (APP_NET, EGRESS_NET):
            self.after["networks"][name]["name"] = "fixture_" + name
        self.relay = self.after["services"][SERVICE] = overlay["services"][SERVICE]
        self.relay["environment"]["PREVIEW_STRIPE_API_RESOLVER"] = "10.64.0.1"
        self.relay["image"] = "node:22.22.1-alpine@sha256:" + "1" * 64
        self.relay["volumes"][0]["source"] = str(self.repo / SOURCE)

    def test_valid(self):
        check_egress_delta(self.before, self.after, self.repo)

    def test_reject_out_of_scope(self):
        for mutation in (
            lambda m: m["services"]["medusa"]["networks"].update({EGRESS_NET: None}),
            lambda m: m["networks"][APP_NET].update(internal=False),
            lambda m: m["networks"][EGRESS_NET].update(external=True),
            lambda m: m["services"][SERVICE].update(ports=["443:443"]),
            lambda m: m["services"][SERVICE]["environment"].update(STRIPE_SECRET_KEY="not-allowed"),
            lambda m: m["services"][SERVICE]["networks"][APP_NET].update(aliases=["other.example"]),
            lambda m: m["services"][SERVICE].update(image="node:latest"),
            lambda m: m["services"][SERVICE]["volumes"][0].update(source="/tmp/unreviewed.cjs"),
            lambda m: m["services"][SERVICE]["environment"].update(PREVIEW_STRIPE_API_RESOLVER="127.0.0.11"),
        ):
            changed = copy.deepcopy(self.after)
            mutation(changed)
            with self.assertRaises(Reject):
                check_egress_delta(self.before, changed, self.repo)


if __name__ == "__main__":
    unittest.main()
