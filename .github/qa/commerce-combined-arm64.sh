#!/usr/bin/env bash
# For this local review only; never access real infrastructure or publish images.
set -euo pipefail

[[ "$(uname -s)/$(uname -m)" == Linux/aarch64 ]]
root="$(git rev-parse --show-toplevel)"
cd "$root"
[[ -z "$(git status --porcelain)" ]]
prefix="commerce-arm-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}-$$"
pg="$prefix-pg"
redis="$prefix-redis"
backend="$prefix-medusa"
cms="$prefix-strapi"
net="$prefix-internal"
temp="$(mktemp -d)"
contract_dir=
created_net=
cleanup() {
  local status=$?
  trap - EXIT
  if (( status != 0 )); then
    report_service "$backend"
    report_service "$cms"
    report_pg_waits
    safe_boot_milestones "$backend"
    safe_boot_milestones "$cms"
  fi
  docker rm -fv "$backend" "$cms" "$redis" "$pg" >/dev/null 2>&1 || true
  if [[ -n "$created_net" ]]; then
    docker network rm "$net" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$temp"
  if [[ -n "$contract_dir" ]]; then rm -rf -- "$contract_dir"; fi
  exit "$status"
}
trap cleanup EXIT

report_service() {
  timeout 6s docker inspect --format 'status={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}' "$1" 2>/dev/null |
    sed "s/^/Service $1: /" || true
}

report_pg_waits() {
  printf '%s\n' 'Fixture PostgreSQL session states / waits / blocked counts (no query text):'
  timeout 6s docker exec -e 'PGOPTIONS=-c statement_timeout=2000' "$pg" \
    psql -X -U fixture -d postgres -Atqc "
      select datname, coalesce(state,'unknown'), coalesce(wait_event_type,'none'),
             coalesce(wait_event,'none'), count(*),
             count(*) filter (where cardinality(pg_blocking_pids(pid)) > 0)
      from pg_stat_activity where datname in ('medusa', 'strapi')
      group by 1,2,3,4 order by 1,2,3,4
    " 2>/dev/null || true
}

safe_boot_milestones() {
  printf 'Recognized startup milestones (%s):\n' "$1"
  # Emit only fixed milestone strings, never full log lines or environment data.
  timeout 6s docker logs --tail 100 "$1" 2>&1 |
    grep -oE 'QA-phase: (migration|catalogue-guard|server) (begin|passed|failed [0-9]+)|Running migrations|Migrations table created successfully|Migration scripts completed|Medusa app initialized|Server is ready|Strapi started successfully|Error starting server' |
    tail -15 || true
}

wait_http() {
  local max_seconds=$1 name=$2 port=$3 path=$4 type=$5
  local deadline=$((SECONDS + max_seconds)) next_snapshot=$((SECONDS + 35))
  local state
  printf 'Waiting up to %ss for %s :%s%s\n' "$max_seconds" "$name" "$port" "$path"
  while (( SECONDS < deadline )); do
    state=$(timeout 6s docker inspect --format '{{.State.Status}}' "$name") || return 1
    if [[ "$state" != running ]]; then
      printf '%s stopped before :%s%s could respond\n' "$name" "$port" "$path" >&2
      return 1
    fi
    if check_http "$name" "$port" "$path" "$type" >/dev/null 2>&1; then return 0; fi
    if (( SECONDS >= next_snapshot )); then
      report_service "$name"
      report_pg_waits
      safe_boot_milestones "$name"
      next_snapshot=$((SECONDS + 35))
    fi
    sleep 2
  done
  printf 'Timed out waiting for %s :%s%s\n' "$name" "$port" "$path" >&2
  return 1
}

wait_ready() {
  local attempts=$1
  shift
  for ((i=1; i<=attempts; i++)); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  printf 'Timed out waiting for %s\n' "$1" >&2
  return 1
}

check_http() {
  timeout 6s docker exec "$1" node -e '
    const [port, path, type] = process.argv.slice(1);
    (async () => {
      const url = new URL(path, "http://127.0.0.1:" + port);
      const response = await fetch(url, {redirect: "manual", signal: AbortSignal.timeout(2500)});
      // Only the local Admin UI may redirect to its trailing-slash form.
      let final = response;
      if (type === "html" && response.status >= 300 && response.status < 400) {
        const target = new URL(response.headers.get("location"), url);
        if (target.origin !== url.origin) process.exit(1);
        final = await fetch(target, {redirect: "error", signal: AbortSignal.timeout(2500)});
      }
      if (!final.ok) process.exit(1);
      if (type === "html" && (!final.headers.get("content-type")?.includes("text/html") ||
          !(await final.text()).includes("<html"))) process.exit(1);
    })().catch(() => process.exit(1))
  ' "$2" "$3" "$4"
}

images() {
  local sha pg_pass image expected_cmd
  sha="$(git rev-parse --short=12 HEAD)"
  pg_pass="$(openssl rand -hex 24)"
  mkdir -p "$temp/env"
  chmod 700 "$temp/env"
  # Dummy integration settings point at this internal network or dead loopback.
  # Fresh, non-reusable values are only for the lifetime of these containers.
  cat > "$temp/env/backend" <<EOF
NODE_ENV=production
DATABASE_URL=postgres://fixture:$pg_pass@postgres:5432/medusa?sslmode=disable
REDIS_URL=redis://redis:6379/0
JWT_SECRET=$(openssl rand -hex 32)
COOKIE_SECRET=$(openssl rand -hex 32)
AUTH_MFA_ENCRYPTION_KEY=$(openssl rand -hex 16)
ORDER_ACCESS_TOKEN_SECRET=$(openssl rand -hex 32)
STORE_CORS=http://127.0.0.1:3000
ADMIN_CORS=http://127.0.0.1:9000
AUTH_CORS=http://127.0.0.1:3000,http://127.0.0.1:9000
STRAPI_API_URL=http://strapi:1337
MEILISEARCH_HOST=http://127.0.0.1:1
MEILISEARCH_BACKEND_API_KEY=fixture-local-only
MEDUSA_DISABLE_TELEMETRY=1
S3_FILE_URL=http://127.0.0.1:1/fixture
S3_ENDPOINT=http://127.0.0.1:1
S3_BUCKET=fixture
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=fixture-local-only
S3_SECRET_ACCESS_KEY=fixture-local-only
KARRIO_API_URL=http://127.0.0.1:1
KARRIO_API_KEY=fixture-local-only
KARRIO_TEST_MODE=true
STRIPE_SECRET_KEY=sk_test_fixture_not_a_real_key
STRIPE_WEBHOOK_SECRET=whsec_fixture_not_a_real_secret
EOF
  cat > "$temp/env/cms" <<EOF
NODE_ENV=production
HOST=0.0.0.0
PORT=1337
DATABASE_CLIENT=postgres
DATABASE_HOST=postgres
DATABASE_PORT=5432
DATABASE_NAME=strapi
DATABASE_USERNAME=fixture
DATABASE_PASSWORD=$pg_pass
DATABASE_SSL=false
APP_KEYS=$(openssl rand -hex 32),$(openssl rand -hex 32)
API_TOKEN_SALT=$(openssl rand -hex 32)
ADMIN_JWT_SECRET=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 32)
TRANSFER_TOKEN_SALT=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -hex 16)
AWS_BUCKET=fixture
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=fixture-local-only
AWS_SECRET_ACCESS_KEY=fixture-local-only
AWS_BASE_URL=http://127.0.0.1:1/fixture
AWS_ENDPOINT=http://127.0.0.1:1
MEILISEARCH_HOST=http://127.0.0.1:1
STRAPI_TELEMETRY_DISABLED=true
EOF
  docker network create --internal "$net" >/dev/null
  created_net=1
  docker run --rm -d --name "$pg" --network "$net" --network-alias postgres \
    -e POSTGRES_USER=fixture -e POSTGRES_PASSWORD="$pg_pass" -e POSTGRES_DB=medusa postgres:16-alpine >/dev/null
  wait_ready 40 docker exec "$pg" pg_isready -h 127.0.0.1 -U fixture -d medusa
  docker exec "$pg" createdb -U fixture strapi
  # Bound lock/statement waits on this disposable database only. Never
  # silently hang on a blocked migration until the complete CI job times out.
  docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -U fixture -d postgres \
    -c "ALTER DATABASE medusa SET lock_timeout = '20s'" \
    -c "ALTER DATABASE medusa SET statement_timeout = '60s'" >/dev/null
  docker run --rm -d --name "$redis" --network "$net" --network-alias redis redis:7-alpine >/dev/null
  wait_ready 30 docker exec "$redis" redis-cli ping
  docker run -d --name "$cms" --network "$net" --network-alias strapi \
    --env-file "$temp/env/cms" "local/commerce-arm64-check-cms:$sha" >/dev/null
  image="local/commerce-arm64-check-backend:$sha"
  # Instrument the exact release startup chain. If Dockerfile CMD changes,
  # fail closed rather than passing a different command than production uses.
  expected_cmd='["sh","-lc","/opt/apps/backend/node_modules/.bin/medusa db:migrate && node /opt/apps/backend/scripts/guard-catalogue-simulation.cjs && /opt/apps/backend/node_modules/.bin/medusa start"]'
  test "$(docker image inspect --format '{{json .Config.Cmd}}' "$image")" = "$expected_cmd"
  docker run -d --name "$backend" --network "$net" --env-file "$temp/env/backend" "$image" sh -lc '
    run_phase() {
      name=$1
      shift
      printf "QA-phase: %s begin\n" "$name"
      if "$@"; then
        printf "QA-phase: %s passed\n" "$name"
      else
        status=$?
        printf "QA-phase: %s failed %s\n" "$name" "$status" >&2
        exit "$status"
      fi
    }
    run_phase migration /opt/apps/backend/node_modules/.bin/medusa db:migrate
    run_phase catalogue-guard node /opt/apps/backend/scripts/guard-catalogue-simulation.cjs
    printf "QA-phase: server begin\n"
    exec /opt/apps/backend/node_modules/.bin/medusa start
  ' >/dev/null
  wait_http 180 "$backend" 9000 /health text
  wait_http 75 "$backend" 9000 /app html
  wait_http 180 "$cms" 1337 /_health text
  wait_http 75 "$cms" 1337 /admin html
  test "$(docker exec "$pg" psql -U fixture -d medusa -Atqc "select to_regclass('public.shopping_cart_grant') is not null and to_regclass('public.shopping_cart_operation') is not null")" = t
  test "$(docker exec "$pg" psql -U fixture -d strapi -Atqc "select to_regclass('public.strapi_core_store_settings') is not null")" = t
  docker restart "$backend" >/dev/null
  wait_http 180 "$backend" 9000 /health text
  echo 'Release-image smoke: native Medusa and Strapi booted; health/Admin and synthetic DB migrations passed.'
}

contracts() {
  # Separately run the existing source HTTP fixture on this architecture. This
  # is not an image-level checkout or a substitute for preview checkout.
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  corepack pnpm install --frozen-lockfile
  corepack pnpm --filter=@3dbyte-tech-store/observability build
  local base
  base="$(realpath "$root/../..")"
  mkdir -p "$base/tmp"
  contract_dir="$(mktemp -d "$base/tmp/commerce-arm-contract.XXXXXX")"
  cat > "$contract_dir/loopback.cjs" <<'NODE'
const net = require('node:net');
const connect = net.Socket.prototype.connect;
const listen = net.Server.prototype.listen;
function isLocal(host) { return ['127.0.0.1', 'localhost', '::1'].includes(host); }
net.Socket.prototype.connect = function (...args) {
  const [options] = net._normalizeArgs(args);
  if (options.path || !isLocal(options.host || 'localhost')) throw Error('Only loopback sockets allowed');
  return connect.apply(this, args);
};
net.Server.prototype.listen = function (...args) {
  if (typeof args[0] === 'number') {
    if (typeof args[1] === 'string') args[1] = '127.0.0.1';
    else args.splice(1, 0, '127.0.0.1');
  } else if (args[0]?.port != null) {
    args[0] = { ...args[0], host: '127.0.0.1' };
  } else throw Error('Only loopback TCP servers allowed');
  return listen.apply(this, args);
};
NODE
  docker run --rm -d --name "$pg" --publish 127.0.0.1:65442:5432 \
    -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=contract-fixture-only postgres:16-alpine >/dev/null
  wait_ready 40 docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres
  docker run --rm -d --name "$redis" --publish 127.0.0.1:65486:6379 redis:7-alpine >/dev/null
  wait_ready 30 docker exec "$redis" redis-cli ping
  (
    cd apps/backend
    env -i PATH="$PATH" HOME="$contract_dir" TMPDIR="$contract_dir" \
      REDIS_URL=redis://127.0.0.1:65486 \
      DB_HOST=localhost DB_PORT=65442 DB_USERNAME=postgres DB_PASSWORD=contract-fixture-only \
      MEDUSA215_CONTRACT_FIXTURE=1 MEDUSA215_LOOPBACK_GUARD=1 MEDUSA_DISABLE_TELEMETRY=1 \
      ORDER_ACCESS_TOKEN_SECRET=fixture-only-order-access-token-separate-from-app \
      NODE_ENV=test TEST_TYPE=integration:http \
      node --dns-result-order=ipv4first --experimental-vm-modules -r "$contract_dir/loopback.cjs" \
        ./node_modules/jest/bin/jest.js --runInBand --forceExit --silent \
        --runTestsByPath integration-tests/http/medusa215-contracts-http.spec.ts \
        --json --outputFile="$contract_dir/result.json"
  )
  node - "$contract_dir/result.json" <<'NODE'
const assert = require('node:assert/strict');
const results = require(process.argv[2]);
assert.equal(results.numPassedTestSuites, 1);
assert.equal(results.numFailedTests, 0);
const tests = results.testResults.flatMap(suite => suite.assertionResults);
for (const title of [
  'hands off guest carts like the standard transfer and releases the lock on a closed cart',
  'reprices eligible mixed rolls through cart adds and removals',
  'migrates disposable data and returns supported product/cart contracts',
  'keeps separate configurations and validates bundle stock and order totals',
]) assert.equal(tests.find(test => test.title === title)?.status, 'passed', title);
console.log('Native ARM64 source contracts: checkout totals, stock, filament, and guest handoff passed.');
NODE
}

case "${1:-}" in
  images) images ;;
  contracts) contracts ;;
  *) echo 'Expected images or contracts mode' >&2; exit 2 ;;
esac
