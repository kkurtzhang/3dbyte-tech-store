#!/usr/bin/env python3
"""Render the complete private transaction topology with fabricated values; never start Docker."""
import json, os, re, subprocess, sys
from pathlib import Path
root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/"deploy/commerce-preview/staged"))
from verify_browse import check_browse
from verify_review import check_review_delta
from verify_sandbox import check_sandbox_delta
from verify_transactional import verify_transactional
from test_transactional_startup import check_startup_lifecycle
app="fixtureonlystripepreview"
assert len(app)==24
filament={"prod_example_one":["variant_fixture_one"],"prod_example_two":["variant_fixture_two"]}
image="node:22.22.1-alpine@sha256:"+"a"*64
sources=list(root.glob("docker-compose.commerce-preview-*.yml"))+list((root/"deploy/commerce-preview/staged").glob("*.json"))
required=set()
for p in sources:
 required.update(re.findall(r"\$\{([A-Z0-9_]+):\?",p.read_text()))
env={k:os.environ[k] for k in ("PATH","HOME") if k in os.environ}
env.update({k:"SYNTHETICnoSecretsPreview"+k for k in required})
env.update(COMPOSE_PROJECT_NAME=app,PREVIEW_CLOUDFLARED_IMAGE="cloudflare/cloudflared:2026.12.1@sha256:"+"b"*64,
 PREVIEW_CLOUDFLARED_TOKEN_FILE=f"/synthetic/{app}/cloudflared.token",
 PREVIEW_STRIPE_WEBHOOK_SECRET_FILE=f"/synthetic/{app}/stripe-sandbox-webhook.secret",
 PREVIEW_STRIPE_GATEWAY_IMAGE=image,PREVIEW_STRIPE_EGRESS_IMAGE=image,PREVIEW_STRIPE_API_RESOLVER="10.64.0.1",
 PREVIEW_FILAMENT_BULK_CATALOG=json.dumps(filament,separators=(",",":")),
 PREVIEW_MEDUSA_PUBLISHABLE_KEY="pk_preview_only_synthetic",PREVIEW_MEILI_WRITER_KEY="privatesyntheticwriterabcdefghijkl",
 PREVIEW_STRIPE_SANDBOX_PUBLISHABLE_KEY="pk_test_"+"p"*32,PREVIEW_STRIPE_SANDBOX_SERVER_KEY="rk_test_"+"k"*32,
 PREVIEW_STRIPE_SANDBOX_WEBHOOK_SECRET="whsec_"+"w"*32)
inv={"dedicated_preview_uuid":app,"observed_raw_checkout_directory":str(root),"approved_gateway_image":image,
 "observed_preview_filament_catalogue":filament,"excluded":{k:["synthetic-unrelated-"+k] for k in ("projects","networks","volumes","databases")}}
d={}
for n in ("phase1","phase2","browse","review","sandbox","stripe-egress","transactional"):
 argv=["docker","compose","-f",f"docker-compose.commerce-preview-{n}.yml"]
 if n=="transactional":
  argv+=["--profile","preview-stripe-ingress"]
 proc=subprocess.run(argv+["config","--format","json"],env=env,text=True,capture_output=True,check=True,cwd=root)
 d[n]=json.loads(proc.stdout)
 print("rendered",n)
check_browse(d["phase1"],d["phase2"],d["browse"],inv)
check_review_delta(d["browse"],d["review"],inv)
check_sandbox_delta(d["review"],d["sandbox"])
verify_transactional(d["sandbox"],d["stripe-egress"],d["transactional"],inv,root)
check_startup_lifecycle(d["transactional"]["services"]["medusa"]["command"])
print("PASS all rendered models and synthetic Medusa startup lifecycle; no service started")
