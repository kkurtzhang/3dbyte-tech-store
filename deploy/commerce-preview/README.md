# Proposed private commerce preview capsule (unpublished)

Base: draft [#278](https://github.com/kkurtzhang/3dbyte-tech-store/pull/278),
exact head `eb25f3744fb75bfbca97bb4bec12b5898dd8975d`, tree
`b686891ae281e5c26fd848f4c6a8a7d6713bc531`. `compose.preview.yml` is an
override; do not replace the root Compose or any staging resource. The
companion preview-only storefront change uses `http://cms:1337` server-side,
leaving public CMS and media URLs separate. This draft is not authorization
to deploy or change an environment.

## Preflight, no deployment

1. Confirm this is the empty dedicated Coolify application/environment with
   automatic deployments disabled. Do not attach the destination’s predefined
   shared network, do not copy settings from staging, and leave **all** domains
   off when initially preparing the project. Choose vetted resource IDs
   for a fresh DB/volumes, Redis, Meilisearch, R2, and Stripe sandbox; freeze
   exact names and a non-secret inventory of protected staging/production
   hosts, buckets/accounts, databases, projects/networks/volumes and existing
   sandbox identifiers. The validator requires that verified inventory in
   operator mode. Synthetic inventory is an offline report only, not evidence
   these resources exist. Actual secret entry, account scopes and deployment
   are separate approvals.
2. Place this capsule in `deploy/commerce-preview/` in a separately reviewed
   source candidate, using the root Compose as the first file. Use a
   local owner-only environment file or a secret store for actual values.
   For verified Coolify, copy the exact dedicated app UUID and full intended
   Git SHA into a private inventory based on
   [the sanitized template](inventory.example.json). Change its classification
   to `verified` only after confirming all entries against the intended
   environment. Keep `COMPOSE_PROFILES=` and use separate app DB names and
   storage/search addresses. Use the synthetic
   source tests for variable shape only. The source tests generate synthetic
   values in temporary storage and never contact a real provider.
   The preview bucket must always be distinct. A [Cloudflare R2 S3 API
   hostname identifies the account](https://developers.cloudflare.com/r2/get-started/s3/),
   not a bucket. A same-account endpoint stays blocked unless the separate,
   least-privilege scope and fresh read-only evidence below pass.
3. Render using the expected Compose binary and pipe to the validator; never
   paste or attach the raw output, which contains secret values.

   ```sh
   set -o pipefail
   docker compose --project-directory . --env-file "$RESTRICTED_ENV_FILE" \
     -f docker-compose.commerce-preview.yml config --format json |
     python3 deploy/commerce-preview/verify-compose.py - "$VERIFIED_NONSECRET_INVENTORY"
   ```

   Add `--profile preview-stripe-ingress` before `config` and
   `--webhook-profile` after the validator inventory argument only to check
   the separately approved Stripe-ingress profile. Never use `--fixture`
   to approve a real environment. Re-run the validator on the actual
   Coolify-resolved Compose before applying any routes. On Coolify v4.7.11,
   the effective `--project-name` is the app UUID, not the Compose file's
   logical name. Verify its UUID against the dedicated stopped application,
   and the full source SHA against the reviewed Git commit. The worker must
   reuse the exact local `<app-uuid>_medusa:<full-commit>` image that Coolify
   assigns the buildable service, with `pull_policy: never`. Check the
   interpolation of `COMPOSE_PROJECT_NAME` against the resolved model; do
   not enter a custom `SOURCE_COMMIT` over Coolify's runtime value. A wrong
   project/image, shared network, host exposure or unexpected route is a
   blocker. A plain local source render has no Coolify-generated image
   tags and is therefore not enough to pass the operator check.
   For [Coolify v4.7.11's include loader](https://github.com/coollabsio/coolify/blob/v4.7.11/app/Services/ComposeIncludeFlattener.php),
   set Base Directory to `/` and Compose Location to
   `/docker-compose.commerce-preview.yml` once separately authorized. The
   file uses one include with an ordered two-file list. Leave custom build
   and start commands empty, keeping one source for Coolify's parser and engine.
   For the future gateway bind, preserve the repository and recheck the final
   rendered configuration before assigning any domain.
4. The project owns two bridges. Only apps on the project application
   network may be considered for a separately approved protected route; the
   internal state network is never joined by the public proxy. PostgreSQL,
   database bootstrap, and Redis are state-only; no host ports, published
   database ports, external network, or external volume is defined. If
   Coolify-generated labels, networking or routing change that topology, stop.
   Do not set domains on state services. Protect the normal review hosts with
   tester access and origin restrictions before any later exposure. Keep CMS
   Admin behind that access policy; browser media comes from an isolated
   approved-media path, not an entire bucket exposure. The server-only CMS
   token is never a public build key. With an unavailable internal CMS,
   storefront content uses its safe local fallback and never retries against
   the gated public CMS host.
5. Separate provider verification: confirm immutable app images and checkpoint
   [the paired rollback plan](https://github.com/kkurtzhang/3dbyte-tech-store/pull/277).
   Confirm synthetic uploads and public catalogue assets, deny unsigned
   entitlement downloads, verify signed scoped reads, and verify the preview
   data is not staging data. For Google, use only an approved testing client
   and exact storefront callback. Confirm internal CMS renders correctly with
   public CMS still gated. Search and media must work for allowed testers
   without broad anonymous access. The capsule does not configure identity,
   DNS, buckets, or payment endpoints.

## Internal health-only bootstrap order

This is an operator sequence after authorization and preflight, not a command
to start the whole stack or enable DNS. A stopped app may have intentional
placeholder hostnames and configuration forms; that is not evidence of a
working service.

1. Keep the application domainless, automatic deploys off, and the Stripe
   ingress profile disabled. Recheck the actual resolved project, dependencies
   and image names before starting any service. Confirm capacity for an
   isolated Meilisearch instance using `deploy/search/docker-compose.yml`;
   its default limits are not a sizing recommendation. Set distinct preview
   index writer credentials for Medusa and CMS and a search-only browser
   credential for preview indexes. Do not reuse the staging search resource.
2. On a supported, scoped operator start, bring up only isolated Postgres,
   its bootstrap, Redis, Medusa server and CMS; verify internal health and
   migration completion. Use private/loopback checks, no public backend or
   CMS domains. If the operator path cannot select those services while
   preserving the validated model, stop rather than starting all services
   with placeholder credentials. Do not call Karrio; keep preview's loopback
   test configuration and manually configure a synthetic flat rate only if
   later checkout review requires it.
3. Create a preview-only Medusa publishable key linked to the synthetic AU
   sales channel and a scoped Strapi read token; do not copy staging keys
   or run the general production/demo seed. The Medusa key is a storefront
   build input, not a secret. Keep the CMS token server-only. Then build and
   smoke-test the storefront internally and, separately, behind approved
   tester access. No actual payment, live shipping label, mail, or OAuth
   callback for this first milestone.
4. A no-media synthetic record can prove search-independent rendering and
   internal health without an asset delivery route. Do not mark search or
   media as passed until allowed browser access is verified. Keep the R2
   bucket private; later verify the separately protected, approved-media
   path and absence of unsigned entitlement downloads. A health check is
   not a provider check. The exact configuration validator still requires
   the selected preview Sandbox identity and test-key form; fake test keys
   do not establish the Sandbox or satisfy operator evidence requirements.
   Keep Stripe disabled in the region until separately testing with genuine
   Sandbox credentials. Keep AI staging untouched.

## Future sandbox Stripe route (off by default)

Keep the opt-in gateway unreachable until a dedicated Stripe Sandbox and
separate route are approved. The only candidate request is **POST** to
`https://commerce-preview-hooks.3dbytetech.com.au/hooks/payment/stripe_stripe`,
to the gateway’s private port 8091. Do not assign this hostname to Medusa, its
Admin, or an unrestricted proxy. Use the normal provider signature checks,
HTTPS and least-scope origin access. The gateway has no mail/Stripe keys
and forwards only the exact route, unmodified request bytes and signature
header to the pinned internal Medusa service. It provides no generic proxy,
does not expose upstream response contents, and does not count a 2xx alone
as payment completion. Use a synthetic Stripe-sandbox payment after
separate authorization to prove actual signature handling, amount, receipt
and one order on ordinary retry. The previous x64 gateway loopback test did
not call Stripe or any provider.

## Verified here

- Exact #278 app and source Compose tree reconstructed and verified. The
  original unmodified storefront built with preview metadata, synthetic local
  catalogue/fonts and isolated outbound requests. The reviewed CMS change was
  separately exercised using standalone Next + Chromium, an internal synthetic
  content service and a dummy protected public CMS. No production service was
  used.
- Official Docker Compose 2.40.3 verified and used for offline synthetic
  config rendering, with/without optional gateway. The renderer was not
  connected to a Docker daemon. The tests cover detected shared topology and
  wrong modes, but don’t prove routing or identity inside a real Coolify host.
- The strict design rejects contacts to existing staging/production
  resources and does not touch AI staging. Real sandbox keys/webhook,
  access-protected routes, R2/Meili and OCI-backed recovery were not configured.

To rerun the offline capsule checks, from the checkout root:
`python3 deploy/commerce-preview/tests/verify-synthetic-model.py` with a
local Docker Compose renderer, and
`node --test deploy/commerce-preview/tests/stripe-ingress.test.cjs`.
The renderer does not start any containers; the Node test uses loopback only.

## Same-account R2 exception (optional, denied by default)

- Independently review [the Cloudflare token scope](https://developers.cloudflare.com/r2/api/tokens/):
  fresh Object Read & Write token limited to the single preview bucket, never
  an account-wide token or a credential shared with staging/production.
- In the private operator inventory, add `protected_r2_bucket_scopes` grouped
  by `staging` and `production`, with each existing listed R2 bucket mapped to
  `{ "account_host": "...", "key_id_sha256": ["..."] }`. Use SHA-256 of UTF-8
  `r2-access-key-id-v1:` + the access key **identifier**; this is not a secret
  access key or a hash of one. No raw keys or account secrets belong in the receipt.
- After separate approval, using the exact preview credential and the reviewed
  account endpoint, record read-only `ListObjectsV2` with `MaxKeys=0` for the
  preview and each inventoried protected bucket in that account. Require success
  for preview and exactly `AccessDenied` for the others; timeout, not found,
  skipped, or generic error is not proof. Do not fetch records or write to
  protected buckets. Account/bucket scope still needs provider-console review;
  these limited probes do not replace it.
- Add a private `shared_r2_evidence` receipt containing `kind`
  (`provider-verified` for real approval), `observed_at_utc` in ISO UTC,
  `account_host`, `bucket`, `key_id_sha256`, `permission` (`Object Read & Write`),
  `scoped_buckets` (the preview bucket only), `operation`
  (`ListObjectsV2-MaxKeys0`), `preview_result` (`Allowed`), and
  `protected_results` (each known same-account protected bucket to `AccessDenied`).
  It expires after 24 hours and cannot be reused after token rotation. This is
  operator-reviewed evidence, not a signed attestation from Cloudflare. Synthetic
  receipts are tested locally and never accepted for actual preflight.
