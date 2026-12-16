#!/usr/bin/env bash
# GitHub-hosted, network-private fixture only. No server or registry credentials.
set -Eeuo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "$(uname -m)" == aarch64 && "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]
proj="commerce-bootstrap-ci-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
scratch=$(mktemp -d)
chmod 700 "$scratch"
umask 077
dc=(docker compose --project-name "$proj" --project-directory "$PWD" --env-file "$scratch/env" -f docker-compose.commerce-health-bootstrap.yml)
created=0
cleanup() {
  local status=$?
  trap - EXIT
  if [[ $created == 1 ]]; then
    if [[ $status != 0 ]]; then
      # Fixed labels/phrases only, never raw logs, config, query text or environment.
      "${dc[@]}" ps --all --format '{{.Service}} {{.State}} {{.Status}}' || true
      local name container
      for name in medusa cms; do
        container=$("${dc[@]}" ps --all -q "$name" || true)
        [[ "$container" =~ ^[0-9a-f]{64}$ ]] || continue
        docker inspect --format "$name restart={{.RestartCount}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}" "$container" || true
        timeout 6s docker logs --tail 120 "$container" 2>&1 |
          grep -oE 'Running migrations|Migrations table created successfully|Migration scripts completed|Medusa app initialized|Server is ready|Strapi started successfully|Error starting server|Meilisearch options are required|Catalogue simulation safety check failed|server does not support SSL|database system is starting up|connection refused|ECONNREFUSED|Customer account coordination secret' |
          sort -u || true
      done
    fi
    "${dc[@]}" down --volumes --remove-orphans --rmi local --timeout 10 >/dev/null || status=1
  fi
  rm -f "$scratch/env"
  rmdir "$scratch"
  exit "$status"
}
trap cleanup EXIT
cat > "$scratch/env" <<ENV
POSTGRES_USER=fixture
POSTGRES_PASSWORD=$(openssl rand -hex 24)
MEDUSA_JWT_SECRET=$(openssl rand -hex 32)
MEDUSA_COOKIE_SECRET=$(openssl rand -hex 32)
ORDER_ACCESS_TOKEN_SECRET=$(openssl rand -hex 32)
INTERNAL_API_TOKEN=$(openssl rand -hex 32)
STRAPI_APP_KEYS=$(openssl rand -hex 32),$(openssl rand -hex 32)
STRAPI_API_TOKEN_SALT=$(openssl rand -hex 32)
STRAPI_ADMIN_JWT_SECRET=$(openssl rand -hex 32)
STRAPI_TRANSFER_TOKEN_SALT=$(openssl rand -hex 32)
STRAPI_JWT_SECRET=$(openssl rand -hex 32)
STRAPI_ENCRYPTION_KEY=$(openssl rand -hex 16)
MEILISEARCH_MASTER_KEY=$(openssl rand -hex 32)
ENV
test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$proj")"
test -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$proj")"
test -z "$(docker network ls -q --filter "label=com.docker.compose.project=$proj")"
"${dc[@]}" config --quiet
created=1
# Public base/package downloads during build only; there is no registry login, push or artifact upload.
"${dc[@]}" pull --ignore-buildable
"${dc[@]}" build
arch() {
  local image
  image=$("${dc[@]}" config --images | grep -Fx "$1")
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/arm64
}
for service in medusa cms postgres-init; do arch "$proj-$service"; done
"${dc[@]}" up -d --no-build --pull never --wait --wait-timeout 250
test "$(docker network inspect --format '{{.Internal}}' "${proj}_bootstrap_state")" = true
for service in medusa cms postgres postgres-init redis meilisearch; do
  cid=$("${dc[@]}" ps --all -q "$service")
  [[ "$cid" =~ ^[0-9a-f]{64}$ ]]
  test "$(docker inspect --format '{{len .NetworkSettings.Networks}}' "$cid")" = 1
  test "$(docker inspect --format '{{range $name, $net := .NetworkSettings.Networks}}{{$name}}{{end}}' "$cid")" = "${proj}_bootstrap_state"
  test "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$cid")" = 0
done
test "$(docker inspect --format '{{.State.ExitCode}}' "$("${dc[@]}" ps --all -q postgres-init)")" = 0
for urls in 'medusa http://127.0.0.1:9000/health http://127.0.0.1:9000/app' 'cms http://127.0.0.1:1337/_health http://127.0.0.1:1337/admin/init'; do
  read -r service health admin <<<"$urls"
  "${dc[@]}" exec -T "$service" node -e '
    const a = require("node:assert/strict");
    (async () => {
      for (const url of process.argv.slice(1)) {
        const response = await fetch(url,{signal: AbortSignal.timeout(5000)});
        a(response.ok, `internal probe HTTP ${response.status}`);
        await response.arrayBuffer();
      }
      for (const k of ["STRIPE_SECRET_KEY","STRIPE_WEBHOOK_SECRET","NEXT_PUBLIC_STRIPE_KEY","CLOUDFLARE_R2_ACCESS_KEY_ID"])
        a.equal(process.env[k], undefined);
      const e = process.env.S3_ENDPOINT ?? process.env.AWS_ENDPOINT;
      a.equal(e,"http://127.0.0.1:1");
    })().catch(error => { console.error(error.message); process.exit(1); });' "$health" "$admin"
done
"${dc[@]}" exec -T postgres psql -X -v ON_ERROR_STOP=1 -U fixture -d commerce_bootstrap_medusa -Atqc \
  "select to_regclass('public.shopping_cart_grant') is not null and to_regclass('public.shopping_cart_operation') is not null" | grep -Fx t
"${dc[@]}" exec -T postgres psql -X -v ON_ERROR_STOP=1 -U fixture -d commerce_bootstrap_medusa -Atqc \
  "select not exists (select 1 from payment_provider where id like '%stripe%')" | grep -Fx t
"${dc[@]}" exec -T postgres psql -X -v ON_ERROR_STOP=1 -U fixture -d commerce_bootstrap_strapi -Atqc \
  "select to_regclass('public.strapi_core_store_settings') is not null" | grep -Fx t
printf 'Native ARM64 health/Admin verified, both app schemas exist, Stripe not registered; fixture uses one internal bridge and inert R2 endpoints.\n'
