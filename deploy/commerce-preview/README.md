# Proposed private commerce preview capsule (unpublished)

Base: draft [#278](https://github.com/kkurtzhang/3dbyte-tech-store/pull/278),
exact head `eb25f3744fb75bfbca97bb4bec12b5898dd8975d`, tree
`b686891ae281e5c26fd848f4c6a8a7d6713bc531`. `compose.preview.yml` is a
an override; do not replace the root Compose or any staging resource. The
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
   Set `COMPOSE_PROJECT_NAME=3dbyte-commerce-preview`, `COMPOSE_PROFILES=`,
   both app DB names and separate storage/search addresses. Use the synthetic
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
   Coolify-resolved Compose before applying any routes; a renamed project,
   shared networking, automatic host exposure or unexpected routes are a
   blocker, not a reason to bypass the validator.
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
