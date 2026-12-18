# Coolify Scoped Redeploys

Use `staging` as the deployment ground truth for staging. Do not use `main` to
decide what should be running in staging.

The default Coolify Docker Compose resource still uses the root
`docker-compose.yml` for full-stack deploys. A full deploy is still the right
choice when `docker-compose.yml`, lockfiles, shared packages, database bootstrap,
or multiple apps changed.

## Release Identity

The storefront health endpoint reports `releaseSha` for post-deploy checks and
AI assistant eval gating. Configure Coolify with a runtime variable:

```sh
STOREFRONT_RELEASE_SHA=$SOURCE_COMMIT
```

Do not create a normal application variable named `SOURCE_COMMIT`. That shadows
Coolify's predefined source commit value and makes `/api/health` report
`unknown`, which can cause the eval workflow to test the previous deployment.

For one-app hotfixes, use a scoped redeploy so Coolify does not rebuild every
service in the compose file.

## Staging filament offers

The eligibility picker in Medusa Admin manages whether individual variants
count towards automatic mix-and-match offers. The picker also edits the
5- and 10-roll rates on the existing native Medusa promotion pair; it does
not activate drafts, change thresholds, or create new promotions. Saving
eligibility and saving rates are separate actions. Choosing all variants
means all current variants; new colours or refills are not opted in
automatically.

1. Deploy the additive backend migration before opening the picker. Verify
   storefront, Medusa API and worker health before changing eligibility.
2. Until the first successful save, the picker reads the existing
   `FILAMENT_BULK_CATALOG` JSON map of product IDs to variant IDs. Verify the
   imported selection against the current offer. Opening Admin does not
   change it. Keep this setting during rollout so the prior application
   image can still be restored.
3. In **Eligible filaments**, search for a product, choose its eligible
   variants, and save. A concurrent edit is rejected, not silently
   overwritten. Saving an empty selection intentionally turns off the
   filament offer; it does not fall back to the environment. Rate edits
   require 0 < five-roll rate < ten-roll rate < 100. Enter rates approved
   for the environment; changing a rate leaves already-started payment
   quotes alone.
4. Verify the offer shows only the saved variants. In a new AU cart,
   exercise 4→5 and 9→10 rolls, then remove a roll. Make sure ordinary
   Add to Cart and the mix picker agree; verify checkout names only the
   applied tier. Test only in Stripe Sandbox unless separately approved.

To prepare the native promotion pair in a new staging environment, configure
`FILAMENT_BULK_5_PERCENT` and `FILAMENT_BULK_10_PERCENT` with agreed test
percentages and run the backend's `prepare-filament-bulk-promotions` script
against staging only. The script creates drafts and never overwrites an
existing pair. Do not reuse preview product IDs or treat Sandbox percentages
as approved public pricing.

Rolling back the app to an older image reverts eligibility sourcing to the
environment map. It does not delete the saved selection; reapplying the new
image restores the saved selection. Avoid deleting the table or restoring
the database solely to roll back this application change.

## Assistant Evaluation Readiness

Every live assistant evaluation first checks storefront release identity, backend
`/health`, and CMS `/admin/init`. Runtime pushes require the expected commit SHA.
Manual and eval-only runs pin the first valid current storefront SHA and require
that same SHA with both services healthy; they do not wait for a CI-only commit
to be deployed. All three checks must pass in one polling iteration.

The workflow supplies `STAGING_HEALTH_URL`, `STAGING_BACKEND_HEALTH_URL`, and
`STAGING_CMS_HEALTH_URL`. The latter two can use matching staging repository
variables for a different staging deployment. These endpoints are unauthenticated
health reads. The gate does not query object storage or unrelated services.

`TIMEOUT_SECONDS` (default 1200) is a shared wall-clock deadline. Each health or
optional Coolify diagnostic request is capped by `REQUEST_TIMEOUT_SECONDS`
(default 10) and the remaining deadline. Timeout logs identify each service's
HTTP status/curl exit code and the observed versus expected storefront SHA.
A failed matching Coolify deployment remains a failure. Investigate the failing
service before rerunning; do not bypass readiness to obtain an evaluation pass.

## Failed GitHub App Delivery Recovery

A prepared, inactive worker can retry original staging push deliveries after
bounded backoff and complete queue/history/CI checks. It does not call the deploy
API or enable automation. See [the safety policy and required setup](webhook-recovery.md)
for App JWT authority, durable state, receiver review and terminal diagnostics.

## Compose Build Stability

The root compose file is tuned for Coolify's webhook path. Coolify runs a full
`docker compose build --pull` for buildable services, so the Medusa worker must
not define its own `build:` block. It reuses the commit-tagged image built by
the `medusa` service:

```yaml
image: ${COMPOSE_PROJECT_NAME:-3dbyte-tech-store}_medusa:${SOURCE_COMMIT:-local}
```

Keep `SOURCE_COMMIT` runtime-only. Coolify injects it for `docker compose up`,
while the buildable `medusa` service receives Coolify's generated commit image
tag during compose parsing. Do not add a separate build-time `SOURCE_COMMIT`
variable, because that would reduce Docker layer-cache reuse.

The observed webhook failures happened while Docker was exporting and unpacking
large BuildKit images after the application build itself had already succeeded.
The duplicated backend image export from `medusa` and `medusa-worker` made that
path much more fragile. Do not rely on setting `COMPOSE_PARALLEL_LIMIT` as a
normal Coolify application variable for this resource: Coolify writes those
variables to the generated compose env file, but that does not make them process
environment variables for the `docker compose build` command.

## Recommended Watch Paths

Configure the staging Coolify application's **Watch Paths** so only runtime or
build inputs queue a deployment. Leaving watch paths blank makes every push to
`staging` rebuild the full compose app, including CI-only and docs-only commits.
That unnecessary rebuild can stress the same Docker image export path that has
failed before.

Use this newline-separated list:

```text
apps/storefront-v3/**
apps/backend/**
apps/cms/**
packages/**
docker/**
docker-compose.yml
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
turbo.json
.dockerignore
.node-version
.nvmrc
```

## Scope Rules

| Scope | Use when changed files are limited to |
| --- | --- |
| `storefront` | `apps/storefront-v3/**` |
| `backend` | `apps/backend/**`, `docker/backend/**` |
| `cms` | `apps/cms/**`, `docker/cms/**` |
| `all` | `docker-compose.yml`, lockfiles, root package files, `packages/**`, `docker/**`, or multiple app scopes |
| `none` | docs-only, workflow-only, deploy-doc, or helper-script changes |

Check a commit range:

```sh
scripts/resolve-deploy-scope.sh origin/staging HEAD
```

## Manual Scoped Redeploy

Run from the checked-out staging revision on the deployment host.

```sh
COOLIFY_PROJECT_NAME="<coolify-compose-project-name>" \
COOLIFY_ENV_FILE="<path-to-coolify-env-file>" \
scripts/coolify-scope-redeploy.sh storefront
```

The project name must match the existing Coolify compose project. In Coolify
logs it appears in commands as `--project-name <value>`.

The helper intentionally uses targeted service commands and avoids
`--remove-orphans`, so a storefront redeploy does not remove Medusa, CMS,
Postgres, Redis, or workers from the existing stack.

## Immediate AI Product Hotfix

For the AI placeholder image fix, the expected scope is `storefront` because
only `apps/storefront-v3/next.config.ts` changed. If the full Coolify deployment
starts rebuilding CMS or Medusa, cancel it and run the scoped storefront redeploy
against the same staging commit instead.

After it succeeds, verify:

```sh
curl -I https://store.staging.3dbytetech.com.au/products/ai-petg-black-175-1kg
curl -I https://store.staging.3dbytetech.com.au/api/health
```

## Longer-Term Split

The clean long-term model is one Coolify resource per deployable app:

- storefront resource: `apps/storefront-v3`
- backend resource: Medusa server and worker
- CMS resource: Strapi
- shared state resource: Postgres and Redis, or managed external equivalents
- shared search resource: current Meilisearch resource

That split lets Coolify auto-deploy only the resource whose watched paths
changed. Until then, use the scoped helper for one-app hotfixes and full deploys
for shared or cross-app changes.
