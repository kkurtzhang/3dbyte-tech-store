#!/usr/bin/env bash
# Build and inspect the exact release Dockerfiles locally on a native ARM64 Linux runner.
# This verification deliberately does not use registry credentials, publish images or start app services.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
[[ "$(uname -s)" == Linux && "$(uname -m)" == aarch64 ]] || {
  echo 'A native Linux ARM64 runner is required for this verification.' >&2
  exit 2
}
command -v docker >/dev/null
docker buildx version >/dev/null
[[ -z "$(git status --porcelain)" ]] || {
  echo 'Use a clean checkout of the candidate commit to avoid untracked files entering the build context.' >&2
  exit 2
}
sha="$(git rev-parse --short=12 HEAD)"
node_version="$(tr -d '[:space:]' < .node-version)"
for app in cms backend; do
  image="local/commerce-arm64-check-${app}:${sha}"
  docker buildx build --platform linux/arm64 --load \
    --file "docker/${app}/Dockerfile.release" --tag "$image" .
  [[ "$(docker image inspect "$image" --format '{{.Os}}/{{.Architecture}}')" == linux/arm64 ]]
  docker run --rm --platform linux/arm64 --network none --entrypoint node \
    "$image" --experimental-transform-types -e '
      const assert = require("node:assert/strict")
      const fs = require("node:fs")
      const [app, pinned] = process.argv.slice(1)
      assert.equal(process.arch, "arm64")
      const built = app === "cms"
        ? ["dist/build/index.html", "dist/src/index.js"]
        : ["public/admin/index.html", "medusa-config.js"]
      assert.equal(process.versions.node, pinned)
      for (const path of built) assert.ok(fs.statSync(path).size > 0, path)
      if (app === "backend") {
        const { resolveFilamentBulkConfig } = require("./src/lib/filament-bulk/config.js")
        assert.equal(typeof resolveFilamentBulkConfig, "function")
        assert.ok(fs.statSync("./src/modules/filament-bulk-config/migrations/Migration20261218100000.js").size > 0)
        import("file:///opt/packages/shared-utils/src/index.ts").then(({ getPromotionSavingsRows }) => {
          assert.equal(typeof getPromotionSavingsRows, "function")
          console.log("backend image: native loader resolves promotion savings")
        }).catch(error => { console.error(error); process.exitCode = 1 })
      }
      console.log(app + " image: arm64, Node " + process.versions.node + ", built Admin and app artifacts present")
    ' "$app" "$node_version"
done
