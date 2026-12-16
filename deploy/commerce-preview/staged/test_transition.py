"""Render staged models with official Compose. No Docker daemon or live systems."""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

from assemble import ROOT, OUT, COMPOSE, STUB
from verify import RAW_SETTINGS, Reject, check

PHASE1=ROOT/"docker-compose.commerce-preview-phase1.yml"
PHASE2=ROOT/"docker-compose.commerce-preview-phase2.yml"
UID="p"*24
INVENTORY={"dedicated_preview_uuid":UID,"excluded":{"projects":["stage-existing","live-existing"],
   "networks":["stage-existing","live-existing"],"volumes":["stage-existing","live-existing"],
   "databases":["medusa","strapi","karrio"]}}
inputs=set(re.findall(r"\$\{([A-Z0-9_]+):\?", PHASE1.read_text()+(OUT/"storefront.json").read_text()))
env={k:hashlib.sha256(("local-inert:"+k).encode()).hexdigest() for k in inputs}
env["POSTGRES_USER"]="fixture"
env["COMPOSE_PROJECT_NAME"]=UID
env["PREVIEW_MEDUSA_PUBLISHABLE_KEY"]="pk_only_a_local_fixture"
env["PREVIEW_MEILI_WRITER_KEY"]="writer_key_only_a_local_fixture"
env["PREVIEW_MEILI_SEARCH_KEY"]="reader_key_only_a_local_fixture"

def render(path, values, *, flatten=False, build_project=False, raw_labels=False):
    with tempfile.TemporaryDirectory() as t:
        tmp=Path(t)
        env_file=tmp/"model.env"
        env_file.write_text("".join(f"{k}={v}\n" for k,v in values.items()))
        clean={"PATH":os.defpath,"HOME":t}
        prefix=[*COMPOSE,"--project-directory",str(ROOT)]
        if build_project:
            prefix+=["--project-name",UID]
        if flatten or raw_labels:
            raw=subprocess.check_output([*prefix,"-f",str(path),"config","--no-interpolate","--no-normalize","--no-path-resolution","--format","json"],text=True,env=clean)
            path=tmp/"flattened.json"
            if raw_labels:
                unexpanded=json.loads(raw)
                for service in unexpanded["services"].values():
                    service["labels"]={"coolify.managed":"true","coolify.applicationUuid":UID,"coolify.type":"application"}
                raw=json.dumps(unexpanded)
            path.write_text(raw)
        return json.loads(subprocess.check_output([*prefix,"--env-file",str(env_file),"-f",str(path),"config","--format","json"],text=True,env=clean,stderr=subprocess.PIPE))

class Transition(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.first,cls.second=render(PHASE1,env),render(PHASE2,env)

    def test_seed_keys_are_not_needed_to_boot_core(self):
        absent={k:v for k,v in env.items() if not k.startswith("PREVIEW_")}
        p1=render(PHASE1,absent)
        check(p1,None,INVENTORY)
        self.assertNotIn("storefront",p1["services"])
        self.assertEqual(p1["services"]["medusa"]["environment"]["MEILISEARCH_BACKEND_API_KEY"],STUB)
        self.assertEqual(p1["services"]["medusa"]["environment"]["STRAPI_API_TOKEN"],"")
        for missing in ("PREVIEW_MEDUSA_PUBLISHABLE_KEY","PREVIEW_STRAPI_READ_TOKEN","PREVIEW_MEILI_SEARCH_KEY"):
            with self.subTest(key=missing),self.assertRaises(subprocess.CalledProcessError):
                render(PHASE2,{k:v for k,v in env.items() if k!=missing})

    def test_provider_off_transition_preserves_state_and_build_paths(self):
        check(self.first,self.second,INVENTORY)
        check(render(PHASE1,env,flatten=True),render(PHASE2,env,flatten=True),INVENTORY)
        for item in self.second["services"].values():
            if "build" in item:
                self.assertEqual(Path(item["build"]["context"]).resolve(), ROOT)
        self.assertEqual(self.second["services"]["storefront"]["build"]["dockerfile"],"apps/storefront-v3/Dockerfile")

    def test_raw_start_matches_build_project_and_rejects_missing_or_wrong_override(self):
        self.assertEqual(render(PHASE1,env,build_project=True),self.first)
        self.assertEqual(render(PHASE2,env,build_project=True),self.second)
        for p in (PHASE1,PHASE2):
            with self.assertRaises(subprocess.CalledProcessError):
                render(p,{k:v for k,v in env.items() if k!="COMPOSE_PROJECT_NAME"})
        wrong=render(PHASE1,dict(env,COMPOSE_PROJECT_NAME="q"*24))
        with self.assertRaises(Reject):
            check(wrong,None,INVENTORY)

    def test_actual_raw_label_allowlist_and_network_settings(self):
        a,b=(render(p,env,raw_labels=True) for p in (PHASE1,PHASE2))
        inv=dict(INVENTORY,coolify_settings=RAW_SETTINGS.copy(),raw_project_build_and_runtime=UID)
        check(a,b,inv,effective_raw=True)
        for config_override in ({"connect_to_docker_network":True},{"is_raw_compose_deployment_enabled":False},
                                {"has_domains_or_routes":True},{"has_custom_commands":True}):
            wrong=dict(inv,coolify_settings=RAW_SETTINGS|config_override)
            with self.assertRaises(Reject):
                check(a,b,wrong,effective_raw=True)
        with self.assertRaises(Reject):
            check(a,b,dict(inv,raw_project_build_and_runtime="q"*24),effective_raw=True)
        for malicious in ({"traefik.enable":"true"},{"coolify.applicationUuid":"q"*24},{"caddy":"preview.invalid"}):
            aa,bb=copy.deepcopy((a,b))
            for model in (aa,bb):
                model["services"]["medusa"]["labels"].update(malicious)
            with self.assertRaises(Reject):
                check(aa,bb,inv,effective_raw=True)
        # Reproduce a managed-mode shared/destination attachment in both models;
        # equal phases alone must never accept it.
        aa,bb=copy.deepcopy((a,b))
        for model in (aa,bb):
            model["networks"][UID]={"name":UID,"external":True}
            for svc in model["services"].values():
                svc["networks"][UID]=None
        with self.assertRaises(Reject):
            check(aa,bb,inv,effective_raw=True)

    def test_protected_identity_rollback_and_provider_fail_closed(self):
        def never(change):
            a,b,i=copy.deepcopy((self.first,self.second,INVENTORY))
            change(a,b,i)
            with self.assertRaises(Reject):
                check(a,b,i)
        never(lambda a,b,i: i["excluded"]["projects"].append(UID))
        never(lambda a,b,i: i["excluded"]["databases"].append("commerce_preview_medusa"))
        never(lambda a,b,i: i["excluded"]["volumes"].append(UID+"_postgres_data"))
        never(lambda a,b,i: b.update(name="q"*24))
        never(lambda a,b,i: b["services"]["postgres"]["environment"].update(POSTGRES_PASSWORD="wrong"))
        never(lambda a,b,i: b["services"]["storefront"].update(ports=[{"published":"3000"}]))
        never(lambda a,b,i: b["services"]["storefront"]["environment"].update(STRIPE_SECRET_KEY="not_allowed"))
        never(lambda a,b,i: b["services"]["storefront"]["build"]["args"].update(STRAPI_READ_TOKEN="not_allowed"))
        never(lambda a,b,i: b["services"]["storefront"]["environment"].update(NEXT_PUBLIC_MEILISEARCH_API_KEY=env["PREVIEW_MEILI_WRITER_KEY"]))
        never(lambda a,b,i: [x["services"]["medusa"]["environment"].update(S3_ENDPOINT="https://outside.invalid") for x in (a,b)])
        never(lambda a,b,i: [x["services"]["medusa"]["environment"].update(MEILISEARCH_BACKEND_API_KEY=STUB) for x in (a,b)])

if __name__=="__main__":
    unittest.main(verbosity=2)
