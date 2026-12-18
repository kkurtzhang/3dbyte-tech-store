#!/usr/bin/env bash
# Validate a locally downloaded database set without modifying a database.
set -euo pipefail
export LC_ALL=C
fail() { printf 'Invalid PostgreSQL backup set: %s\n' "$1" >&2; exit 1; }
[[ $# == 3 ]] || fail 'supply manifest path and both expected database names'
manifest=$1
medusa_db=$2
cms_db=$3
db_re='[A-Za-z0-9_][A-Za-z0-9_.-]*'
run_re='[0-9]{8}T[0-9]{6}Z-[A-Za-z0-9]{12}'
hex_re='[0-9a-f]{64}'
[[ "$medusa_db" =~ ^$db_re$ && "$cms_db" =~ ^$db_re$ && "$medusa_db" != "$cms_db" ]] ||
  fail 'expected database names must be valid and distinct'
[[ -f "$manifest" && ! -L "$manifest" ]] || fail 'missing manifest'
dir="$(dirname -- "$manifest")"
exec 3< "$manifest"
IFS= read -r header <&3 || fail 'missing header'
[[ "$header" =~ ^3dbyte-postgres-backup-v1$'\t'($run_re)$ ]] || fail 'malformed header'
run_id="${BASH_REMATCH[1]}"
[[ "$(basename -- "$manifest")" == "postgres-${run_id}.manifest.tsv" ]] || fail 'run ID and filename disagree'
declare -A seen=()
row_re="^($db_re)"$'\t'"([^[:space:]]+)"$'\t'"($hex_re)$"
while IFS= read -r line <&3 || [[ -n "$line" ]]; do
  [[ "$line" =~ $row_re ]] || fail 'malformed row'
  db="${BASH_REMATCH[1]}" name="${BASH_REMATCH[2]}" hash="${BASH_REMATCH[3]}"
  [[ "$name" == "${db}-${run_id}.dump.gz" ]] || fail 'database or run ID and dump filename disagree'
  [[ ! ${seen[$db]+present} ]] || fail 'duplicate database'
  seen[$db]=1
  dump="${dir}/${name}"
  [[ -f "$dump" && ! -L "$dump" ]] || fail 'dump file missing'
  actual="$(sha256sum < "$dump")"
  [[ "${actual%% *}" == "$hash" ]] || fail 'dump SHA-256 mismatch'
  gzip -t -- "$dump" || fail 'invalid gzip stream'
done
[[ ${seen[$medusa_db]+present} && ${seen[$cms_db]+present} ]] || fail 'required database missing'
printf 'Verified PostgreSQL backup set %s (both application databases).\n' "$run_id"
