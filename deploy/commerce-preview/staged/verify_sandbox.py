#!/usr/bin/env python3
"""Verify the Stripe sandbox Compose delta, not live provider or network readiness."""
import argparse
import copy
import json
from pathlib import Path
import re
import sys

from verify import Reject, require
from verify_browse import check_browse
from verify_review import check_review_delta

FLAG = "COMMERCE_PREVIEW_STRIPE_SANDBOX"
PUBLIC = "NEXT_PUBLIC_STRIPE_KEY"


def check_sandbox_delta(review, sandbox):
    restored = copy.deepcopy(sandbox)
    front = restored["services"]["storefront"]
    runtime, build = front["environment"], front["build"]["args"]
    backend = restored["services"]["medusa"]["environment"]
    baseline = review["services"]["storefront"]
    require(runtime.pop(FLAG, None) == backend.pop(FLAG, None) == "true",
            "both services must opt in to the Stripe sandbox")
    key = runtime.pop(PUBLIC, "")
    require(re.fullmatch(r"pk_test_[A-Za-z0-9_]{16,256}", key) and
            key == build.pop(PUBLIC, None) == backend.pop(PUBLIC, None),
            "matching test publishable key at build, storefront runtime and Medusa")
    require(re.fullmatch(r"[sr]k_test_[A-Za-z0-9_]{16,256}", backend.pop("STRIPE_SECRET_KEY", "")),
            "Medusa test server key")
    require(re.fullmatch(r"whsec_[A-Za-z0-9_]{16,256}", backend.pop("STRIPE_WEBHOOK_SECRET", "")),
            "Medusa endpoint signing secret")
    require(backend.get("COMMERCE_PREVIEW_HEALTH_ONLY") == "false",
            "sandbox replaces only provider-off Medusa mode")
    backend["COMMERCE_PREVIEW_HEALTH_ONLY"] = "true"
    for target, before in ((runtime, baseline["environment"]), (build, baseline["build"]["args"])):
        require(before[PUBLIC] == "", "source UI/cart review model must be provider-off")
        target[PUBLIC] = ""
    require(restored == review, "no unrelated change to services, networks, routes, build options or state")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("phase1", "phase2", "browse", "review", "inventory"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--effective-raw", action="store_true")
    options = parser.parse_args()
    try:
        first, second, browse, review, inventory = (json.loads(getattr(options, key).read_text()) for key in
                                                   ("phase1", "phase2", "browse", "review", "inventory"))
        check_browse(first, second, browse, inventory, effective_raw=options.effective_raw)
        check_review_delta(browse, review, inventory)
        check_sandbox_delta(review, json.load(sys.stdin))
    except Reject as error:
        print("BLOCKED private Stripe sandbox: " + str(error))
        return 1
    except (ValueError, KeyError, AttributeError, OSError, TypeError):
        print("BLOCKED private Stripe sandbox: missing or malformed setting")
        return 1
    print("PASS private Stripe sandbox config; pairing, egress and webhook still unverified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
