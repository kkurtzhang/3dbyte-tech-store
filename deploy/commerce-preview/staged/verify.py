#!/usr/bin/env python3
"""Check read-only phase transition from two resolved Compose models. Never print values."""
import argparse
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from assemble import SITE, API, CMS, SEARCH, MEDIA, DB, CMS_DB, CARRIER_DB, STUB

CORE = {"postgres", "postgres-init", "redis", "medusa", "cms", "meilisearch"}
NETWORKS = {"preview_apps", "preview_state"}
MOUNTS = {
    "postgres": {("postgres_data", "/var/lib/postgresql/data"), ("postgres_socket", "/var/run/postgresql")},
    "postgres-init": {("postgres_socket", "/var/run/postgresql")},
    "redis": {("redis_data", "/data")},
    "meilisearch": {("meilisearch_data", "/meili_data")},
}

class Reject(Exception):
    pass

def require(value, label):
    if not value:
        raise Reject(label)

RAW_SETTINGS = {
    "is_raw_compose_deployment_enabled": True,
    "connect_to_docker_network": False,
    "is_auto_deploy_enabled": False,
    "is_preview_deployments_enabled": False,
    "has_domains_or_routes": False,
    "has_custom_commands": False,
}

def check(p1, p2, inv, *, effective_raw=False):
    phase1_only = p2 is None
    if phase1_only:
        p2 = p1
    uid = inv["dedicated_preview_uuid"]
    require(isinstance(uid, str) and re.fullmatch("[a-z0-9]{24}", uid), "dedicated preview UUID")
    raw_labels = {"coolify.managed":"true","coolify.applicationUuid":uid,"coolify.type":"application"}
    if effective_raw:
        supplied = inv.get("coolify_settings", {})
        require(all(supplied.get(k) is v for k,v in RAW_SETTINGS.items()), "verified Raw mode, no automatic networking or routes")
        require(inv.get("raw_project_build_and_runtime")==uid, "verified matching Raw project variable in build and runtime")
    for k in ("projects", "networks", "volumes", "databases"):
        values = inv["excluded"][k]
        require(isinstance(values, list) and bool(values)
            and all(isinstance(x, str) and x for x in values), "protected resource inventory")
    excluded = {k:{v.lower() for v in items} for k,items in inv["excluded"].items()}
    require(uid not in excluded["projects"], "project collides with protected project")
    require(not {DB,CMS_DB,CARRIER_DB} & excluded["databases"], "database names collide with protected state")
    require(p1["name"]==p2["name"]==uid, "same effective Coolify project")
    require(p1["networks"]==p2["networks"] and p1["volumes"]==p2["volumes"], "unchanged bridges and volumes")
    require(set(p1["networks"])==NETWORKS, "expected bridge set")
    for k,v in p1["networks"].items():
        require(v["name"]==uid+"_"+k and v["name"] not in excluded["networks"]
            and v.get("internal") is True and not v.get("external") and v["driver"]=="bridge",
            "each bridge is project-only")
    require(set(p1["volumes"])=={name for mounts in MOUNTS.values() for name,_ in mounts}, "expected state volumes")
    for k,v in p1["volumes"].items():
        require(v["name"]==uid+"_"+k and v["name"] not in excluded["volumes"]
            and not v.get("external") and not v.get("driver_opts"), "each volume belongs only to this resource")
    a,b=p1["services"],p2["services"]
    require(set(a)==CORE and set(b)==(CORE if phase1_only else CORE|{"storefront"}), "expected services and phase two adds only storefront")
    for k in CORE:
        require(a[k]==b[k], "core service definition unchanged")
    for name,v in b.items():
        nets={"preview_state"} if name in {"postgres","postgres-init","redis"} else NETWORKS
        require(set(v["networks"])==nets and all(not x for x in v["networks"].values()), "service bridge layout")
        expected_labels = raw_labels if effective_raw else {}
        require(v.get("labels", {}) == expected_labels, "only exact same-app Raw ownership labels")
        require(not any(v.get(k) for k in ("ports","network_mode","extra_hosts","privileged","devices","cap_add","provider","links","external_links")), "no injected route/host capability")
        mounts=v.get("volumes",[])
        require(len(mounts)==len(MOUNTS.get(name,())) and all(x["type"]=="volume" for x in mounts)
            and {(x["source"],x["target"]) for x in mounts}==MOUNTS.get(name,set()), "per-service state mapping")
        for env in (v.get("environment",{}),v.get("build",{}).get("args",{})):
            require(not any(env[k] for k in env if k.startswith(("STRIPE_","NEXT_PUBLIC_STRIPE_","CLOUDFLARE_R2_","GOOGLE_","RESEND_","STRAPI_RESEND_","DEEPSEEK_","LANGFUSE_"))), "provider inputs stay unconfigured")
    be=b["medusa"]["environment"]; cms=b["cms"]["environment"]
    for env,db in ((be,DB),(cms,CMS_DB)):
        d=urlsplit(env["DATABASE_URL"])
        require(d.scheme=="postgresql" and d.hostname=="postgres" and d.port==5432
            and d.path=="/"+db and d.query=="sslmode=disable" and not d.fragment, "isolated Postgres destination")
        require(env["MEILISEARCH_HOST"]=="http://meilisearch:7700", "private search destination")
    require(b["postgres"]["environment"]["POSTGRES_DB"]==DB and cms["DATABASE_NAME"]==CMS_DB and
        b["postgres-init"]["environment"]["STRAPI_DATABASE_NAME"]==CMS_DB and
        b["postgres-init"]["environment"]["KARRIO_DATABASE_NAME"]==CARRIER_DB, "unchanged initialization databases")
    require(be["COMMERCE_PREVIEW_HEALTH_ONLY"]=="true" and be["APP_ENV"]==cms["APP_ENV"]=="commerce-preview",
        "Stripe-free preview profile")
    require(be["S3_ENDPOINT"]==be["S3_FILE_URL"]==cms["AWS_ENDPOINT"]==cms["AWS_BASE_URL"]=="http://127.0.0.1:1"
        and be["S3_ACCESS_KEY_ID"]==be["S3_SECRET_ACCESS_KEY"]==cms["AWS_ACCESS_KEY_ID"]==cms["AWS_SECRET_ACCESS_KEY"]=="intentionally-inert",
        "inert media config only")
    require(be["KARRIO_API_URL"]=="http://127.0.0.1:1" and be["KARRIO_TEST_MODE"]=="true"
        and be["ORDER_EMAILS_ENABLED"]==be["MAILDEV_ENABLED"]=="false", "carrier and mail disabled")
    master=b["meilisearch"]["environment"]["MEILI_MASTER_KEY"]
    writer=be["MEILISEARCH_BACKEND_API_KEY"]
    require(len(master)>=16 and master!=writer and len(writer)>=16 and not cms["MEILISEARCH_CMS_API_KEY"],
        "search master not shared and CMS index writes remain unavailable")
    if phase1_only:
        return
    front=b["storefront"]["environment"]; args=b["storefront"]["build"]["args"]
    require(front["APP_ENV"]=="commerce-preview","storefront uses the no-AI preview profile")
    for env in (front,args):
        require(env["NEXT_PUBLIC_SITE_URL"]==SITE and env["NEXT_PUBLIC_MEDUSA_BACKEND_URL"]==API and
            env["NEXT_PUBLIC_STRAPI_URL"]==CMS and env["NEXT_PUBLIC_CDN_SPACE_DOMAIN"]==MEDIA and
            env["NEXT_PUBLIC_MEILISEARCH_HOST"]==SEARCH and env["NEXT_PUBLIC_STRAPI_READ_TOKEN"]=="",
            "same intended public origins, no public CMS token")
    require(front["STRAPI_SERVER_URL"]=="http://cms:1337" and front["MEDUSA_SERVER_BACKEND_URL"]=="http://medusa:9000"
        and front["MEILISEARCH_SERVER_HOST"]=="http://meilisearch:7700", "server-only private service origins")
    key=front["NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY"]
    require(key==args["NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY"] and bool(re.fullmatch(r"pk_[a-zA-Z0-9_-]{12,}",key)), "fresh preview store key required")
    token=front["STRAPI_READ_TOKEN"]
    require(bool(token) and token==be["STRAPI_API_TOKEN"] and all(token not in item for k,item in front.items() if k.startswith("NEXT_PUBLIC_") and item)
        and "STRAPI_READ_TOKEN" not in args and token not in args.values(), "server-only CMS read key")
    reader=front["NEXT_PUBLIC_MEILISEARCH_API_KEY"]
    require(reader==args["NEXT_PUBLIC_MEILISEARCH_API_KEY"] and all(len(x)>=16 for x in (reader,writer,master)) and len({reader,writer,master})==3
        and writer!=STUB and master not in front.values() and master not in args.values()
        and writer not in args.values() and writer not in front.values(), "distinct preview search identities")
    require(be["MEILISEARCH_PRODUCT_INDEX_NAME"]==front["NEXT_PUBLIC_MEILISEARCH_PRODUCT_INDEX_NAME"]=="preview_products", "same dedicated product index")

def main():
    p=argparse.ArgumentParser()
    p.add_argument("phase1",type=Path)
    p.add_argument("inventory",type=Path)
    p.add_argument("--phase2",type=Path)
    p.add_argument("--effective-raw",action="store_true",help="validate the actual Coolify Raw-rendered model and recorded settings")
    args=p.parse_args()
    try:
        phase2=json.loads(args.phase2.read_text()) if args.phase2 else None
        check(json.loads(args.phase1.read_text()),phase2,json.loads(args.inventory.read_text()),effective_raw=args.effective_raw)
        print("PASS same-resource protected preview phase transition; no provider values printed.")
    except Reject as e:
        print("BLOCKED staged preview: "+str(e))
        return 1
    except (ValueError, KeyError, AttributeError, OSError, TypeError):
        print("BLOCKED staged preview: invalid model or inventory")
        return 1
    return 0

if __name__=="__main__":
    raise SystemExit(main())
