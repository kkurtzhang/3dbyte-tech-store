#!/usr/bin/env python3
"""Assert the optional Raw Stripe webhook is an add-only resolved Compose delta."""
import argparse
import copy
import json
from pathlib import Path, PurePosixPath
import re

from verify import Reject, require

SERVICE = "stripe-ingress"
PROFILE = "preview-stripe-ingress"
NETWORKS = {"preview_ingress", "preview_apps"}
SECRET = "preview_stripe_webhook_signing"
GATEWAY_SOURCE = "deploy/commerce-preview/stripe-ingress.cjs"
PINNED_NODE = re.compile(r"(?:docker\.io/library/)?node:22\.22\.1-alpine@sha256:[a-f0-9]{64}")


def check_webhook_delta(base, proposed, review):
    """Precondition: the independent verifier already accepted the baseline."""
    require(base.get("name") == review["dedicated_preview_uuid"], "exact dedicated Raw project identity")
    app = base["services"]["medusa"]
    connector = base["services"]["preview-connector"]
    for network in NETWORKS:
        value = base["networks"][network]
        require(value.get("name") == base["name"] + "_" + network and value.get("driver") == "bridge"
                and value.get("internal") is True and not value.get("external"),
                "both gateway bridges are internal and dedicated to the exact Raw project")

    require("preview_apps" in app["networks"] and "preview_ingress" not in app["networks"]
            and "preview_ingress" in connector["networks"] and "preview_apps" not in connector["networks"],
            "the only added edge is from the connector to Medusa through the gateway")

    out = copy.deepcopy(proposed)
    require(SERVICE not in base["services"], "use a baseline with the webhook overlay absent")
    gateway = out["services"].pop(SERVICE)
    require(gateway.pop("entrypoint", None) is None, "default image entrypoint only")
    added_secrets = out["secrets"]
    require(SECRET not in base.get("secrets", {}), "use a baseline without the webhook signing file")
    signing = added_secrets.pop(SECRET)
    if not added_secrets and "secrets" not in base:
        out.pop("secrets")
    require(out == base, "only the isolated gateway and its single signing file may differ")
    signing_file = PurePosixPath(signing["file"])
    require(set(signing) <= {"name", "file"} and signing.get("name", base["name"] + "_" + SECRET) == base["name"] + "_" + SECRET
            and signing_file.is_absolute() and ".." not in signing_file.parts and signing_file.parent.name == base["name"]
            and signing_file.name == "stripe-sandbox-webhook.secret",
            "owner-only signing file path under the exact Raw project; no inline signing data")
    require(gateway.get("image") == review["approved_gateway_image"]
            and PINNED_NODE.fullmatch(gateway["image"]), "explicit digest for the approved official Node image")

    networks = gateway.get("networks")
    require(isinstance(networks, dict) and set(networks) == NETWORKS and not any(networks.values()),
            "gateway joins only the two exact bridges with no aliases or network overrides")

    project = PurePosixPath(review["observed_raw_checkout_directory"])
    require(project.is_absolute() and ".." not in project.parts and project != PurePosixPath("/"),
            "record the observed absolute checkout directory")
    require(gateway["volumes"] == [{
        "type": "bind", "source": str(project / GATEWAY_SOURCE), "target": "/opt/stripe-ingress.cjs",
        "read_only": True, "bind": {"create_host_path": False},
    }], "single exact committed gateway script mount; no private file or data mounts")

    expected = {
        "profiles": [PROFILE], "platform": "linux/arm64", "command": ["node", "/opt/stripe-ingress.cjs", "--verify-sandbox-signature"],
        "user": "1000:1000", "init": True, "read_only": True, "cap_drop": ["ALL"],
        "security_opt": ["no-new-privileges:true"], "pids_limit": 32, "restart": "unless-stopped",
        "depends_on": {"medusa": {"condition": "service_healthy", "required": True}},
        "secrets": [{"source": SECRET, "target": "/run/secrets/" + SECRET}],
    }
    labels = connector.get("labels")
    if labels:
        expected["labels"] = labels
    require(gateway.get("mem_limit") in (134217728, "134217728", "128m"), "bounded gateway memory")
    require({k: v for k, v in gateway.items() if k not in {"image", "networks", "volumes", "mem_limit"}} == expected,
            "exact gateway service; no publication, other secrets, ports, command, privileges or route labels")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("baseline", "webhook", "inventory"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    try:
        check_webhook_delta(*(json.loads(getattr(args, field).read_text()) for field in
                              ("baseline", "webhook", "inventory")))
    except Reject as error:
        print("BLOCKED webhook preflight: " + str(error))
        return 1
    except (KeyError, ValueError, AttributeError, OSError, TypeError):
        print("BLOCKED webhook preflight: missing or invalid resolved model/observed inventory")
        return 1
    print("PASS isolated webhook-only model delta. Provider and actual route are not verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
