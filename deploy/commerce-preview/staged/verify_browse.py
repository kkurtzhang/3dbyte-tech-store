#!/usr/bin/env python3
"""Check the optional same-host preview ingress against #279's unchanged Raw models."""
import argparse
import copy
import json
from pathlib import Path
import re

from assemble import SITE
from verify import Reject, check, require

INGRESS = "preview_ingress"
EGRESS = "preview_connector_egress"
CONNECTOR = "preview-connector"
SECRET = "preview_cloudflared_token"
ORIGINS = {
    "NEXT_PUBLIC_MEDUSA_BACKEND_URL": SITE,
    "NEXT_PUBLIC_MEILISEARCH_HOST": SITE,
    "NEXT_PUBLIC_STRAPI_URL": "",
    "NEXT_PUBLIC_CDN_SPACE_DOMAIN": "",
}
COMMAND = ["tunnel", "--no-autoupdate", "--metrics", "127.0.0.1:2000",
           "--disable-path-normalization=false", "run", "--token-file", "/run/secrets/" + SECRET]
IMAGE_RE = re.compile(r"cloudflare/cloudflared:(20\d{2})\.(0?[1-9]|1[0-2])\.\d+@sha256:[a-f0-9]{64}")


def check_browse(first, second, browse, inventory, *, effective_raw=False):
    check(first, second, inventory, effective_raw=effective_raw)
    uid = inventory["dedicated_preview_uuid"]
    out = copy.deepcopy(browse)
    require(set(out) == set(second) | {"secrets"}, "only a connector secret extends the original Compose model")
    require(set(out["networks"]) == set(second["networks"]) | {INGRESS, EGRESS},
            "exactly two new dedicated bridges")
    for name, internal in ((INGRESS, True), (EGRESS, False)):
        network = out["networks"].pop(name)
        require(set(network) <= {"name", "driver", "internal", "ipam"} and not network.get("ipam"), "no external network or network driver overrides")
        require(network["name"] == uid + "_" + name and network["driver"] == "bridge" and
                network.get("internal", False) is internal and
                network["name"] not in inventory["excluded"]["networks"], "new project-only bridge")
    secrets = out.pop("secrets")
    require(set(secrets) == {SECRET} and set(secrets[SECRET]) <= {"name", "file"} and
            secrets[SECRET].get("name", uid + "_" + SECRET) == uid + "_" + SECRET,
            "single project-owned token-file secret; not inline")
    filename = Path(secrets[SECRET]["file"])
    require(filename.is_absolute() and ".." not in filename.parts and
            filename.parent.name == uid and filename.name == "cloudflared.token",
            "private token path ends in the exact app UUID and cloudflared.token")
    require(set(out["services"]) == set(second["services"]) | {CONNECTOR}, "only one added connector")
    agent = out["services"].pop(CONNECTOR)
    image = IMAGE_RE.fullmatch(agent.get("image", ""))
    require(image and tuple(map(int, image.groups())) >= (2026, 11), "Cloudflare image pinned to reviewed version and digest")
    expected = {
        "command": COMMAND,
        "depends_on": {"storefront": {"condition": "service_healthy", "required": True}},
        "user": "65532:65532",
        "read_only": True,
        "cap_drop": ["ALL"],
        "security_opt": ["no-new-privileges:true"],
        "restart": "unless-stopped",
        "secrets": [{"source": SECRET, "target": "/run/secrets/" + SECRET}],
        "entrypoint": None,
        "platform": "linux/arm64",
        "pids_limit": 128,
    }
    expected_labels = second["services"]["storefront"].get("labels")
    if expected_labels:
        expected["labels"] = expected_labels
    require(agent.get("networks") == {INGRESS: None, EGRESS: {"gw_priority": 1}} or
            agent.get("networks") == {INGRESS: {}, EGRESS: {"gw_priority": 1}},
            "connector has only private storefront access and dedicated egress")
    require(agent.get("mem_limit") in (134217728, "134217728", "128m"), "connector memory bound")
    require({k: v for k, v in agent.items() if k not in {"image", "networks", "mem_limit"}} == expected,
            "exact isolated connector service; no ports, env credentials, devices or custom mounts")
    front = out["services"]["storefront"]
    require(INGRESS in front["networks"] and not front["networks"].pop(INGRESS),
            "storefront joins only the isolated connector ingress bridge")
    require(front["environment"].pop("COMMERCE_PREVIEW_BROWSE_INGRESS") == "true",
            "explicit browse-only runtime gate")
    original = second["services"]["storefront"]
    scoped_healthcheck = [
        "CMD-SHELL", 'node -e "fetch(\'http://127.0.0.1:3000/\', { signal: AbortSignal.timeout(4000) })'
        '.then(async (r) => process.exit(r.ok && (await r.text()).includes(\'Private commerce preview\')'
        ' ? 0 : 1)).catch(() => process.exit(1))"',
    ]
    require(front["healthcheck"]["test"] == scoped_healthcheck, "health probe stays on local browse shell")
    front["healthcheck"]["test"] = original["healthcheck"]["test"]
    for current, before in ((front["environment"], original["environment"]),
                            (front["build"]["args"], original["build"]["args"])):
        for key, value in ORIGINS.items():
            require(current[key] == value, "same browser origin and no public CMS or media origin")
            current[key] = before[key]
    require(out == second, "all core, volume, app, provider, and other storefront settings unchanged")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("phase1", "phase2", "browse", "inventory"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--effective-raw", action="store_true")
    args = parser.parse_args()
    try:
        check_browse(*(json.loads(getattr(args, key).read_text()) for key in
                       ("phase1", "phase2", "browse", "inventory")), effective_raw=args.effective_raw)
    except Reject as error:
        print("BLOCKED preview ingress: " + str(error))
        return 1
    except (ValueError, KeyError, AttributeError, OSError, TypeError):
        print("BLOCKED preview ingress: invalid model or inventory")
        return 1
    print("PASS same-host preview overlay. Cloudflare enforcement must be checked separately.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
