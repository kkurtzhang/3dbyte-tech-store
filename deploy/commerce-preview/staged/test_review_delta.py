import copy
import json
from pathlib import Path
import unittest

from verify import Reject
from verify_review import check_review_delta, HEALTH

class ReviewTest(unittest.TestCase):
    def setUp(self):
        cfg = json.loads(Path(__file__).with_name("review-ingress.json").read_text())
        self.catalogue = {"prod_reviewblue": ["variant_reviewpla"], "prod_reviewred": ["variant_reviewpetg"]}
        self.inv = {"observed_preview_filament_catalogue": self.catalogue}
        self.browse = {"name": "synthetic-preview-app", "services": {
            "storefront": {"build": {"args": {}}, "environment": {"COMMERCE_PREVIEW_BROWSE_INGRESS": "true"},
                           "healthcheck": {"test": ["CMD", "previous"]}},
            "medusa": {"environment": {"COMMERCE_PREVIEW_HEALTH_ONLY": "true"}},
            "cms": {"networks": {"preview_apps": None, "preview_state": None}},
        }}
        self.review = copy.deepcopy(self.browse)
        f = self.review["services"]["storefront"]
        overlay = cfg["services"]["storefront"]
        f["build"]["args"].update(overlay["build"]["args"])
        f["environment"].update(overlay["environment"])
        f["healthcheck"].update(overlay["healthcheck"])
        self.review["services"]["medusa"]["environment"]["FILAMENT_BULK_CATALOG"] = json.dumps(self.catalogue)

    def test_checked_delta_passes(self):
        check_review_delta(self.browse, self.review, self.inv)

    def test_wrong_mappings_are_denied(self):
        m = self.review["services"]["medusa"]["environment"]
        for invalid in ("{}", '{"prod_reviewblue":["variant_other"],"prod_reviewred":["variant_other"]}',
                        '{"prod_reviewblue":["variant_other"],"prod_reviewred":["variant_valid"]}',
                        '{"prod_reviewblue":["variant_wrong"],"prod_reviewblue":["variant_reviewpla"],"prod_reviewred":["variant_reviewpetg"]}'):
            with self.subTest(invalid=invalid), self.assertRaises(Reject):
                m["FILAMENT_BULK_CATALOG"] = invalid
                check_review_delta(self.browse, self.review, self.inv)

    def test_provider_and_unrelated_network_changes_are_denied(self):
        for mutate in (
            lambda r: r["services"]["storefront"]["build"]["args"].update(NEXT_PUBLIC_STRIPE_KEY="fixture-nonempty-not-a-key"),
            lambda r: r["services"]["medusa"]["environment"].update(COMMERCE_PREVIEW_HEALTH_ONLY="false"),
            lambda r: r["services"]["medusa"]["environment"].update(UNAPPROVED_PROVIDER_SETTING="fixture-nonempty"),
            lambda r: r["services"]["storefront"]["environment"].update(COMMERCE_PREVIEW_BROWSE_INGRESS="true"),
            lambda r: r["services"]["storefront"]["healthcheck"].update(test=["CMD", "non-review-probe"]),
            lambda r: r["services"]["cms"]["networks"].update(unapproved=None),
        ):
            modified = copy.deepcopy(self.review)
            mutate(modified)
            with self.assertRaises(Reject):
                check_review_delta(self.browse, modified, self.inv)

if __name__ == "__main__":
    unittest.main()
