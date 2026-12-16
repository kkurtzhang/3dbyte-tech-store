#!/usr/bin/env python3
"""Assemble reviewed, provider-off staged models using an official Compose renderer."""
import argparse
import json
import os
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent
COMPOSE = [os.environ["COMPOSE_BINARY"]] if os.environ.get("COMPOSE_BINARY") else ["docker", "compose"]
NAME = "${COMPOSE_PROJECT_NAME:?Set COMPOSE_PROJECT_NAME to the dedicated Coolify app UUID}"
SITE = "https://commerce-preview.3dbytetech.com.au"
API = "https://commerce-preview-api.3dbytetech.com.au"
CMS = "https://commerce-preview-cms.3dbytetech.com.au"
SEARCH = "https://commerce-preview-search.3dbytetech.com.au"
MEDIA = "commerce-preview-media.3dbytetech.com.au"
DB = "commerce_preview_medusa"
CMS_DB = "commerce_preview_strapi"
CARRIER_DB = "commerce_preview_karrio"
STUB = "inert-bootstrap-not-a-search-key"

def load(path):
    cmd = [*COMPOSE, "--project-directory", str(ROOT), "-f", str(ROOT/path),
        "config", "--no-interpolate", "--no-normalize", "--no-path-resolution", "--format", "json"]
    return json.loads(subprocess.check_output(cmd, text=True))

def make():
    health = load("docker-compose.commerce-health-bootstrap.yml")
    standard = load("docker-compose.commerce-preview.yml")
    services = health["services"]
    for name, svc in services.items():
        svc["networks"] = ["preview_apps", "preview_state"] if name in ("medusa", "cms", "meilisearch") else ["preview_state"]
        # No host routing in source. Coolify/Access routing is a separate, reviewed step.
    for svc in services.values():
        env = svc.get("environment", {})
        for k, v in list(env.items()):
            if isinstance(v, str):
                env[k] = v.replace("commerce_bootstrap_medusa", DB).replace("commerce_bootstrap_strapi", CMS_DB).replace("commerce_bootstrap_karrio", CARRIER_DB)
    backend, cms = services["medusa"]["environment"], services["cms"]["environment"]
    backend.update(STORE_CORS=SITE, ADMIN_CORS=API, AUTH_CORS=SITE+","+API, STOREFRONT_URL=SITE,
        MEDUSA_BACKEND_URL=API, STRAPI_API_TOKEN="${PREVIEW_STRAPI_READ_TOKEN:-}",
        MEILISEARCH_BACKEND_API_KEY="${PREVIEW_MEILI_WRITER_KEY:-"+STUB+"}",
        ADDRESS_MANUAL_REINDEX_ENABLED="false", ADDRESS_REINDEX_ENABLED="false",
        KNOWLEDGE_REFERENCE_INDEX_ENABLED="false", KNOWLEDGE_REFERENCE_PRODUCT_IDS="",
        PRODUCT_DOCUMENT_SYNC_ENABLED="false", RATE_LIMIT_REDIS_URL="redis://redis:6379/2")
    cms.update(DATABASE_NAME=CMS_DB, MEILISEARCH_CMS_API_KEY="")
    # Keep the core private and the bridge internal so a later approved access gateway,
    # not an app or database port, is the only outside path.
    core = {"name": NAME, "services": services, "networks": {
        "preview_apps": {"driver": "bridge", "internal": True},
        "preview_state": {"driver": "bridge", "internal": True}},
        "volumes": health["volumes"]}

    storefront = standard["services"]["storefront"]
    storefront.pop("expose", None)
    storefront["networks"] = ["preview_apps", "preview_state"]
    storefront["depends_on"] = {x:{"condition":"service_healthy"} for x in ("medusa","cms","meilisearch")}
    runtime = storefront["environment"]
    if isinstance(runtime, list):
        runtime = dict(value.split("=",1) for value in runtime)
        storefront["environment"] = runtime
    build = storefront["build"]["args"]
    for env in (runtime, build):
        for k in list(env):
            if k.startswith(("STRIPE_", "NEXT_PUBLIC_STRIPE_", "OTEL_", "LANGFUSE_", "NEXT_PUBLIC_SPACE_")):
                env.pop(k)
        env.update(NEXT_PUBLIC_SITE_URL=SITE,NEXT_PUBLIC_MEDUSA_BACKEND_URL=API,NEXT_PUBLIC_STRAPI_URL=CMS,
            NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="${PREVIEW_MEDUSA_PUBLISHABLE_KEY:?Set PREVIEW_MEDUSA_PUBLISHABLE_KEY}",
            NEXT_PUBLIC_MEILISEARCH_HOST=SEARCH,
            NEXT_PUBLIC_MEILISEARCH_API_KEY="${PREVIEW_MEILI_SEARCH_KEY:?Set PREVIEW_MEILI_SEARCH_KEY}",
            NEXT_PUBLIC_STRAPI_READ_TOKEN="",NEXT_PUBLIC_CDN_SPACE_DOMAIN=MEDIA)
        for category,value in {
             "INDEX_NAME":"products", "PRODUCT_INDEX_NAME":"products", "CATEGORY_INDEX_NAME":"categories",
             "BRAND_INDEX_NAME":"brands", "BLOG_INDEX_NAME":"blog", "PRODUCT_DOCUMENT_INDEX_NAME":"product_documents_public"}.items():
            env["NEXT_PUBLIC_MEILISEARCH_"+category]="preview_"+value
    runtime.update(STRAPI_READ_TOKEN="${PREVIEW_STRAPI_READ_TOKEN:?Set PREVIEW_STRAPI_READ_TOKEN}",
        STRAPI_SERVER_URL="http://cms:1337",MEDUSA_SERVER_BACKEND_URL="http://medusa:9000",
        MEILISEARCH_SERVER_HOST="http://meilisearch:7700",APP_ENV="commerce-preview",
        RATE_LIMIT_REDIS_URL="redis://redis:6379/2",OTEL_SDK_DISABLED="true")
    for key,value in {
        "PRODUCT":"products", "CATEGORY":"categories", "BRAND":"brands", "PRODUCT_DOCUMENT":"product_documents_public",
        "ADDRESS":"addresses", "LOCALITY":"localities", "KNOWLEDGE_REFERENCE":"knowledge_references"}.items():
        backend[f"MEILISEARCH_{key}_INDEX_NAME"]="preview_"+value
    cms.update(MEILISEARCH_BLOG_INDEX_NAME="preview_blog",MEILISEARCH_BLOG_CATEGORY_INDEX_NAME="preview_blog_post_categories")
    return {ROOT/"docker-compose.commerce-preview-phase1.yml":core, OUT/"storefront.json":{"services":{"storefront":storefront}}}

if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--check",action="store_true")
    flags=p.parse_args()
    for path,model in make().items():
        content=json.dumps(model,indent=2,sort_keys=True)+"\n"
        if flags.check:
            if path.read_text()!=content:
                raise SystemExit("staged source is stale: "+str(path.relative_to(ROOT)))
        else:
            path.write_text(content)
