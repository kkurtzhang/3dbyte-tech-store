"""Run with a real standalone Compose renderer; no daemon or credentials."""
import copy
import unittest

from test_transition import PHASE1, PHASE2, ROOT, UID, INVENTORY, env, render
from verify import RAW_SETTINGS, Reject, check
from verify_browse import check_browse

BROWSE = ROOT / "docker-compose.commerce-preview-browse.yml"
VALUES = dict(env, PREVIEW_CLOUDFLARED_IMAGE="cloudflare/cloudflared:2026.11.0@sha256:" + "a" * 64,
              PREVIEW_CLOUDFLARED_TOKEN_FILE="/private/fixture/" + UID + "/cloudflared.token")


class BrowseCompose(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.first, cls.second = render(PHASE1, VALUES), render(PHASE2, VALUES)
        cls.browse = render(BROWSE, VALUES)

    def test_external_ingress_is_additive_and_baseline_remains_strict(self):
        check_browse(self.first, self.second, self.browse, INVENTORY)
        self.assertEqual(render(BROWSE, VALUES, build_project=True), self.browse)
        self.assertEqual(render(BROWSE, VALUES, flatten=True), self.browse)
        with self.assertRaises(Reject):
            check(self.first, self.browse, INVENTORY)

    def test_additive_ingress_supports_only_exact_raw_ownership_labels(self):
        a, b, c = (render(p, VALUES, raw_labels=True) for p in (PHASE1, PHASE2, BROWSE))
        inv = dict(INVENTORY, coolify_settings=RAW_SETTINGS.copy(), raw_project_build_and_runtime=UID)
        check_browse(a, b, c, inv, effective_raw=True)
        c["services"]["preview-connector"]["labels"]["traefik.enable"] = "true"
        with self.assertRaises(Reject):
            check_browse(a, b, c, inv, effective_raw=True)

    def test_access_route_path_normalization_is_explicit_and_required(self):
        flag = "--disable-path-normalization=false"
        command = self.browse["services"]["preview-connector"]["command"]
        self.assertLess(command.index(flag), command.index("run"))
        for value in (None, "--disable-path-normalization=true"):
            with self.subTest(value=value), self.assertRaises(Reject):
                candidate = copy.deepcopy(self.browse)
                candidate["services"]["preview-connector"]["command"] = [
                    arg if arg != flag else value for arg in command if arg != flag or value is not None
                ]
                check_browse(self.first, self.second, candidate, INVENTORY)

    def test_mismatches_are_rejected(self):
        for label, change in {
            "published port": lambda c: c["services"]["preview-connector"].update(ports=[{"published": "3000"}]),
            "state membership": lambda c: c["services"]["preview-connector"]["networks"].update(preview_state=None),
            "external storefront network": lambda c: c["services"]["storefront"]["networks"].update(preview_connector_egress=None),
            "state change": lambda c: c["services"]["medusa"]["environment"].update(STRAPI_API_URL="https://other.invalid"),
            "external network": lambda c: c["networks"]["preview_ingress"].update(external=True),
            "inline token": lambda c: c["services"]["preview-connector"].update(environment={"TUNNEL_TOKEN": "fixture"}),
            "different token path": lambda c: c["secrets"]["preview_cloudflared_token"].update(file="/private/other/cloudflared.token"),
            "mutable image": lambda c: c["services"]["preview-connector"].update(image="cloudflare/cloudflared:latest"),
            "public CMS": lambda c: c["services"]["storefront"]["build"]["args"].update(NEXT_PUBLIC_STRAPI_URL="https://cms.invalid"),
            "health path outside browse gate": lambda c: c["services"]["storefront"]["healthcheck"].update(test=["CMD-SHELL", "curl /api/health"]),
            "empty CMS key": lambda c: c["services"]["storefront"]["environment"].update(STRAPI_READ_TOKEN=""),
            "unsafe runtime capability": lambda c: c["services"]["preview-connector"].update(privileged=True),
        }.items():
            with self.subTest(label=label), self.assertRaises(Reject):
                candidate = copy.deepcopy(self.browse)
                change(candidate)
                check_browse(self.first, self.second, candidate, INVENTORY)


if __name__ == "__main__":
    unittest.main(verbosity=2)
