#!/usr/bin/env python3
"""Validate the normalized Stripe relay delta with a private stdin, not provider reachability."""
import argparse
import copy
import ipaddress
import json
from pathlib import Path
import re
import sys

from verify import Reject, require

APP_NET = "preview_stripe_api"
EGRESS_NET = "preview_stripe_api_egress"
SERVICE = "stripe-api-egress"
SOURCE = "deploy/commerce-preview/staged/stripe-api-egress.cjs"


def check_egress_delta(sandbox, candidate, repo):
    restored = copy.deepcopy(candidate)
    nets = restored["networks"]
    require(nets.pop(APP_NET)["internal"] is True, "relay-to-Medusa network must stay internal")
    require(nets.pop(EGRESS_NET).get("internal", False) is False, "only relay requires egress")
    for name in (APP_NET, EGRESS_NET):
        net = candidate["networks"][name]
        require(net.get("driver") == "bridge" and not net.get("external") and not net.get("driver_opts"),
                "both relay networks must be dedicated local bridges")
        require(net.get("name") == f"{candidate['name']}_{name}", "relay network belongs to this preview project")
    apps = restored["services"]["medusa"]["networks"]
    require(not apps.pop(APP_NET), "Medusa may only join the internal relay network")
    relay = restored["services"].pop(SERVICE)
    require(relay.pop("entrypoint", None) is None, "default image entrypoint only")
    require(set(relay) <= {"image","platform","user","init","read_only","cap_drop","cap_add",
                          "security_opt","pids_limit","mem_limit","restart","command",
                          "environment","networks","volumes","labels"}, "egress service has unexpected options")
    require(set(relay["networks"]) == {APP_NET, EGRESS_NET}, "relay's only networks are its two dedicated bridges")
    require(relay["networks"][APP_NET] == {"aliases": ["api.stripe.com"]} and
            relay["networks"][EGRESS_NET] == {"gw_priority": 1}, "Stripe hostname and relay default route")
    require(re.fullmatch(r"(?:docker.io/library/)?node:22\.22\.1-alpine(?:[\w.-]*)@sha256:[a-f0-9]{64}",
                         relay["image"]), "pin reviewed Node 22 Alpine by digest")
    require(relay["platform"] == "linux/arm64" and relay["user"] == "1000:1000" and
            relay["init"] is True and relay["read_only"] is True and relay["cap_drop"] == ["ALL"] and
            relay["cap_add"] == ["NET_BIND_SERVICE"] and relay["security_opt"] == ["no-new-privileges:true"],
            "relay is read-only and binds only its internal dedicated service port")
    require(relay.get("pids_limit") == 32 and str(relay.get("mem_limit")) in ("96m", "100663296") and
            relay.get("restart") == "unless-stopped", "relay resource limits")
    require(relay["command"] == ["node", "/opt/stripe-api-egress.cjs"], "fixed relay executable")
    require(len(relay["volumes"]) == 1, "only relay source mount allowed")
    vol = relay["volumes"][0]
    require(vol["type"] == "bind" and vol["target"] == "/opt/stripe-api-egress.cjs" and
            vol["read_only"] is True and vol.get("bind", {}).get("create_host_path") is False and
            Path(vol["source"]).resolve() == (repo / SOURCE).resolve(), "single read-only verified relay source")
    env = relay["environment"]
    require(set(env) == {"PREVIEW_STRIPE_API_RESOLVER"}, "no keys or other env are needed by the relay")
    resolver = ipaddress.IPv4Address(env["PREVIEW_STRIPE_API_RESOLVER"])
    require(not (resolver.is_loopback or resolver.is_link_local or resolver.is_unspecified or resolver.is_multicast)
            and resolver != ipaddress.IPv4Address("255.255.255.255"), "reviewed routable IPv4 DNS resolver")
    # Coolify can apply the same three Raw ownership labels to every service.
    require(relay.get("labels") == candidate["services"]["medusa"].get("labels"), "only existing Raw ownership labels")
    require(restored == sandbox, "no other differences, ports, scope, providers or state changes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sandbox", type=Path)
    parser.add_argument("repo", type=Path)
    args = parser.parse_args()
    try:
        check_egress_delta(json.loads(args.sandbox.read_text()), json.load(sys.stdin), args.repo)
    except (Reject, ValueError, KeyError, AttributeError, TypeError, OSError):
        print("BLOCKED private Stripe egress: rejected or malformed relay topology")
        return 1
    print("PASS fixed Stripe-only egress config; actual connectivity and TLS still require verification")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
