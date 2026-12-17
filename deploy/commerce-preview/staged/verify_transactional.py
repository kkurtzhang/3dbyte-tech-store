#!/usr/bin/env python3
"""Check only the resolved isolated worker and authenticated webhook addition."""
import argparse
import copy
import json
from pathlib import Path
import sys

from verify import Reject, require
from verify_stripe_webhook import SERVICE, SECRET, check_webhook_delta
from verify_stripe_api_egress import check_egress_delta

MEDUSA_MIGRATE = "/opt/apps/backend/node_modules/.bin/medusa db:migrate"
MEDUSA_CATALOGUE_GUARD = "node /opt/apps/backend/scripts/guard-catalogue-simulation.cjs"
MEDUSA_START = "exec /opt/apps/backend/node_modules/.bin/medusa start"
MEDUSA_TRANSACTION_START = [
    "sh", "-lc",
    "COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS=false " + MEDUSA_MIGRATE +
    " && " + MEDUSA_CATALOGUE_GUARD + " && " + MEDUSA_START,
]

REDIS_BASE = ["redis-server", "--appendonly", "yes", "--maxmemory", "192mb", "--maxmemory-policy", "allkeys-lru"]
REDIS_QUEUE = ["redis-server", "--appendonly", "yes", "--appendfsync", "always",
               "--maxmemory", "192mb", "--maxmemory-policy", "noeviction"]


def verify_transactional(sandbox, egress, live_model, receipt, repo):
    check_egress_delta(sandbox, egress, repo)
    worker = copy.deepcopy(live_model)
    require(worker["services"].pop(SERVICE, None), "transactional preview requires signed ingress enabled")
    require(worker["secrets"].pop(SECRET, None), "signed ingress has exactly one private signing file")
    if not worker["secrets"] and "secrets" not in egress:
        worker.pop("secrets")
    check_webhook_delta(worker, live_model, receipt)
    medusa = worker["services"]["medusa"]
    baseline_medusa = egress["services"]["medusa"]
    require(baseline_medusa.get("command") is None
            and medusa.pop("command", None) == MEDUSA_TRANSACTION_START,
            "only the migration subprocess disables sandbox webhook processing")
    # Compose may render use of the image's CMD as an explicit null.
    if "command" in baseline_medusa:
        medusa["command"] = None
    environment = medusa["environment"]
    require(environment.pop("COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS", None) == "true"
            and environment.get("MEDUSA_WORKER_MODE") == "shared"
            and environment.get("REDIS_URL") == "redis://redis:6379/0",
            "activate only the private Medusa subscriber and queue")
    require(egress["services"]["medusa"]["environment"]["MEDUSA_WORKER_MODE"] == "server", "exact egress baseline")
    environment["MEDUSA_WORKER_MODE"] = "server"
    redis = worker["services"]["redis"]
    require(redis["command"] == REDIS_QUEUE and egress["services"]["redis"]["command"] == REDIS_BASE,
            "queue model must not evict acknowledged sandbox events")
    redis["command"] = REDIS_BASE
    require(worker == egress, "no other changes to isolated resources, keys or networks")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("sandbox", "egress", "receipt", "repo"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    try:
        verify_transactional(*(json.loads(getattr(args, arg).read_text()) for arg in ("sandbox", "egress")),
                             json.load(sys.stdin), json.loads(args.receipt.read_text()), args.repo)
    except (Reject, KeyError, ValueError, OSError, AttributeError, TypeError):
        print("BLOCKED private transaction preview: invalid resolved model")
        return 1
    print("PASS private transaction model; live sandbox identity, routing and payment still require verification")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
