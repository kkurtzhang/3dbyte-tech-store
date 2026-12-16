#!/usr/bin/env bash
set -euo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${PG_BACKUP_DIR:-${ROOT_DIR}/backups/postgres}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ENV_FILE="${PG_BACKUP_ENV_FILE:-${ROOT_DIR}/.env}"

if [ -f "${ENV_FILE}" ]; then
  set -a
  # shellcheck source=/dev/null
  source "${ENV_FILE}"
  set +a
fi

: "${POSTGRES_USER:?Set POSTGRES_USER}"
: "${OCI_NAMESPACE:?Set OCI_NAMESPACE}"
: "${OCI_BACKUP_BUCKET:?Set OCI_BACKUP_BUCKET}"

# Load the environment first, so configured DB names and explicit backup lists
# match the databases created by the same Compose project.
MEDUSA_DB="${POSTGRES_DB:-medusa}"
CMS_DB="${STRAPI_DATABASE_NAME:-strapi}"
IFS=',' read -r -a DATABASES <<< "${PG_BACKUP_DATABASES:-${MEDUSA_DB},${CMS_DB}}"
declare -A seen=()
for index in "${!DATABASES[@]}"; do
  database="${DATABASES[$index]}"
  database="${database#"${database%%[![:space:]]*}"}"
  database="${database%"${database##*[![:space:]]}"}"
  if [[ ! "$database" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*$ ]]; then
    printf 'Invalid database name in PG_BACKUP_DATABASES.\n' >&2
    exit 1
  fi
  if [[ ${seen[$database]+present} ]]; then
    printf 'Duplicate database name in PG_BACKUP_DATABASES.\n' >&2
    exit 1
  fi
  seen[$database]=1
  DATABASES[$index]="$database"
done
if [[ "$MEDUSA_DB" == "$CMS_DB" ]]; then
  printf 'Medusa and Strapi must use distinct database names.\n' >&2
  exit 1
fi
for required_db in "$MEDUSA_DB" "$CMS_DB"; do
  included=false
  for database in "${DATABASES[@]}"; do
    if [ "$database" = "$required_db" ]; then
      included=true
      break
    fi
  done
  if [ "$included" != true ]; then
    printf 'PG_BACKUP_DATABASES must include both configured app databases (missing %s).\n' "$required_db" >&2
    exit 1
  fi
done

mkdir -p "${BACKUP_DIR}"

compose_args=(-f "${ROOT_DIR}/docker-compose.yml")
if [ -f "${ENV_FILE}" ]; then
  compose_args=(--env-file "${ENV_FILE}" "${compose_args[@]}")
fi

# Build and verify every dump before uploading any object. A unique suffix keeps
# timed jobs and same-second retries from sharing the completion marker.
staging="$(mktemp -d "${BACKUP_DIR}/.pg-backup-${TIMESTAMP}-XXXXXXXXXXXX")"
trap 'rm -rf -- "$staging"' EXIT
run_id="${staging##*/.pg-backup-}"
manifest="postgres-${run_id}.manifest.tsv"
printf '3dbyte-postgres-backup-v1\t%s\n' "$run_id" > "${staging}/${manifest}"

for database in "${DATABASES[@]}"; do
  name="${database}-${run_id}.dump.gz"
  docker compose "${compose_args[@]}" \
    exec -T postgres pg_dump \
      --username="${POSTGRES_USER}" \
      --dbname="${database}" \
      --format=custom \
      --no-owner \
      --no-acl \
    | gzip -9 > "${staging}/${name}"
  checksum="$(sha256sum < "${staging}/${name}")"
  printf '%s\t%s\t%s\n' "$database" "$name" "${checksum%% *}" >> "${staging}/${manifest}"
done

bash "${ROOT_DIR}/scripts/verify-postgres-backup-set.sh" "${staging}/${manifest}" "$MEDUSA_DB" "$CMS_DB"

upload() {
  oci os object put \
    --auth "${OCI_CLI_AUTH:-instance_principal}" \
    --region "${OCI_REGION:-ap-sydney-1}" \
    --namespace-name "${OCI_NAMESPACE}" \
    --bucket-name "${OCI_BACKUP_BUCKET}" \
    --name "${OCI_BACKUP_PREFIX:-postgres/}$1" \
    --file "${staging}/$2" \
    --storage-tier "${OCI_STORAGE_TIER:-Archive}" \
    --force
}

for database in "${DATABASES[@]}"; do
  name="${database}-${run_id}.dump.gz"
  upload "${database}/${name}" "$name"
done
# Upload the run marker last. A dump without its marker is not a complete set.
upload "sets/${manifest}" "$manifest"
for path in "${staging}/"*; do mv -- "$path" "$BACKUP_DIR/"; done

find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name '*.dump.gz' -o -name 'postgres-*.manifest.tsv' \) \
  -mtime +"${PG_BACKUP_RETENTION_DAYS:-14}" -delete
