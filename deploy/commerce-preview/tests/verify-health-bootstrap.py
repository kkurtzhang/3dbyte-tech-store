"""Render the private health fixture without store, Stripe, or provider credentials."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

root = Path(__file__).resolve().parents[3]
file = root / "docker-compose.commerce-health-bootstrap.yml"
binary = [os.environ["COMPOSE_BINARY"]] if os.environ.get("COMPOSE_BINARY") else ["docker", "compose"]
source = file.read_text()
required = set(re.findall(r'\$\{([A-Z0-9_]+):\?', source))
allowed = {
    "POSTGRES_USER", "POSTGRES_PASSWORD", "MEDUSA_JWT_SECRET", "MEDUSA_COOKIE_SECRET",
    "ORDER_ACCESS_TOKEN_SECRET", "INTERNAL_API_TOKEN", "STRAPI_APP_KEYS", "STRAPI_API_TOKEN_SALT",
    "STRAPI_ADMIN_JWT_SECRET", "STRAPI_TRANSFER_TOKEN_SALT", "STRAPI_JWT_SECRET", "STRAPI_ENCRYPTION_KEY",
    "MEILISEARCH_MASTER_KEY",
}
assert required == allowed, required ^ allowed
uuid = "z" * 24
with tempfile.TemporaryDirectory() as tmp:
    env_file = Path(tmp) / "test.env"
    env_file.write_text("".join(f"{key}=inert-local-fixture-not-provider-credential-7891\n" for key in sorted(allowed)))
    cmd = [*binary, "--project-directory", str(root), "--project-name", uuid, "--env-file", str(env_file),
        "-f", str(file), "config", "--format", "json"]
    host = {"PATH": os.defpath, "HOME": tmp}
    first = json.loads(subprocess.check_output(cmd, text=True, env=host))
    # Even accidental host env settings must never reach these containers.
    copied = {**host, "STRIPE_SECRET_KEY": "unusable-stripe-shaped", "GOOGLE_CLIENT_ID": "unusable-goog",
              "CLOUDFLARE_R2_ACCESS_KEY_ID": "unusable-r2", "MEILISEARCH_HOST": "https://unusable.invalid"}
    assert json.loads(subprocess.check_output(cmd, text=True, env=copied)) == first
    env_file.write_text(env_file.read_text().replace("POSTGRES_PASSWORD=", "WITHHELD_PASSWORD="))
    assert subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=host).returncode != 0
services = first["services"]
assert set(services) == {"postgres", "postgres-init", "redis", "medusa", "cms", "meilisearch"}
assert set(first["networks"]) == {"bootstrap_state"}
network = first["networks"]["bootstrap_state"]
assert network.get("internal") is True and not network.get("external") and network["name"] == uuid+"_bootstrap_state"
for svc in services.values():
    assert set(svc["networks"]) == {"bootstrap_state"}
    assert not any(svc.get(k) for k in ("ports", "labels", "privileged", "devices", "network_mode"))
    for mount in svc.get("volumes", []):
        assert mount["type"] == "volume"
    assert not any(k.startswith(("STRIPE_", "GOOGLE_", "CLOUDFLARE_", "RESEND_", "NEXT_PUBLIC_"))
        for k in svc.get("environment", {}))
for key, volume in first["volumes"].items():
    assert volume["name"] == uuid + "_" + key and not volume.get("external") and not volume.get("driver_opts")
for key in ("medusa", "cms"):
    assert services[key]["environment"]["APP_ENV"] == "commerce-preview"
    assert services[key]["environment"]["MEILISEARCH_HOST"] == "http://meilisearch:7700"
    assert services[key]["depends_on"]["postgres-init"]["condition"] == "service_completed_successfully"
    assert services[key]["depends_on"]["meilisearch"]["condition"] == "service_healthy"
assert services["medusa"]["environment"]["COMMERCE_PREVIEW_HEALTH_ONLY"] == "true"
assert services["medusa"]["environment"]["MEILISEARCH_BACKEND_API_KEY"] == "inert-bootstrap-not-a-search-key"
assert services["cms"]["environment"]["MEILISEARCH_CMS_API_KEY"] == ""
assert services["medusa"]["environment"]["S3_ENDPOINT"] == "http://127.0.0.1:1"
assert services["cms"]["environment"]["AWS_ENDPOINT"] == "http://127.0.0.1:1"
search = services["meilisearch"]
assert search["image"] == "getmeili/meilisearch:v1.31.0" and search["platform"] == "linux/arm64"
assert search["environment"]["MEILI_MAX_INDEXING_THREADS"] == "1"
print("PASS health-only Compose: UUID-isolated network/volumes, no storefront, provider keys, routes or public egress")
