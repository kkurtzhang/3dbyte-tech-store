#!/usr/bin/env python3
"""Compare a private UI/cart review model to its independently checked browse model."""
import argparse
import copy
import json
from pathlib import Path
import re

from verify import Reject, require
from verify_browse import check_browse

HEALTH = [
    "CMD-SHELL",
    'node -e "fetch(\'http://127.0.0.1:3000/api/health\', { signal: AbortSignal.timeout(4000) }).then(async (r) => process.exit(r.ok && (await r.json()).service === \'storefront\' ? 0 : 1)).catch(() => process.exit(1))"',
]
ID = re.compile(r"[A-Za-z0-9_]{4,128}")


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "no duplicate filament product bindings")
        result[key] = value
    return result


def check_review_delta(browse, review, inventory):
    out = copy.deepcopy(review)
    front = out["services"]["storefront"]
    before = browse["services"]["storefront"]
    require(front["environment"].pop("COMMERCE_PREVIEW_REVIEW_INGRESS") == "true",
            "explicit private UI/cart-only gate")
    require(front["environment"].get("COMMERCE_PREVIEW_BROWSE_INGRESS") == "false",
            "browse and cart modes are mutually exclusive")
    front["environment"]["COMMERCE_PREVIEW_BROWSE_INGRESS"] = "true"
    require(front["healthcheck"]["test"] == HEALTH, "review readiness must exercise the manifest-backed gate")
    front["healthcheck"]["test"] = before["healthcheck"]["test"]
    for env in (front["build"]["args"], front["environment"]):
        require(env.pop("NEXT_PUBLIC_STRIPE_KEY") == "", "no publishable Stripe key in the cart-only overlay")
    medusa = out["services"]["medusa"]["environment"]
    require(medusa["COMMERCE_PREVIEW_HEALTH_ONLY"] == "true", "existing provider-off backend remains required")
    catalogue = json.loads(medusa.pop("FILAMENT_BULK_CATALOG"), object_pairs_hook=unique_pairs)
    require(type(catalogue) is dict and len(catalogue) >= 2, "at least two fixture filament products are required")
    variants = set()
    for product, sku_variants in catalogue.items():
        require(product.startswith("prod_") and ID.fullmatch(product), "fixture catalogue product identifier")
        require(type(sku_variants) is list and bool(sku_variants), "at least one eligible variant in each fixture product")
        for variant in sku_variants:
            require(isinstance(variant, str) and variant.startswith("variant_") and ID.fullmatch(variant)
                    and variant not in variants, "each eligible variant must be uniquely bound")
            variants.add(variant)
    require(catalogue == inventory["observed_preview_filament_catalogue"],
            "resolved mapping must match the independently recorded preview-only AU catalogue")
    require(out == browse, "no other change to secrets, provider, services, networks, images, routes or volumes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("phase1", "phase2", "browse", "review", "inventory"):
        parser.add_argument(field, type=Path)
    parser.add_argument("--effective-raw", action="store_true")
    args = parser.parse_args()
    try:
        first, second, browse, review, inventory = (json.loads(getattr(args, field).read_text()) for field in
                                                      ("phase1", "phase2", "browse", "review", "inventory"))
        check_browse(first, second, browse, inventory, effective_raw=args.effective_raw)
        check_review_delta(browse, review, inventory)
    except Reject as error:
        print("BLOCKED private commerce review: " + str(error))
        return 1
    except (ValueError, KeyError, AttributeError, OSError, TypeError):
        print("BLOCKED private commerce review: invalid model, inventory, or missing required setting")
        return 1
    print("PASS isolated private cart review model; effective operator evidence remains required")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
