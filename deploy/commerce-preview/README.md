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
   The preflight blocks a reused R2 API host as well as a reused bucket:
   a same-account preview bucket is not sufficient for this strict capsule.
3. Render using the expected Compose binary and pipe to the validator; never
   paste or attach the raw output, which contains secret values.

   ```sh
   set -o pipefail
   docker compose --project-directory . --env-file "$RESTRICTED_ENV_FILE" \
     -f docker-compose.yml -f deploy/commerce-preview/compose.preview.yml \
     config --format json |
     python3 deploy/commerce-preview/verify-compose.py - "$VERIFIED_NONSECRET_INVENTORY"
   ```

   Add `--profile preview-stripe-ingress` before `config` and
   `--webhook-profile` after the validator inventory argument only to check
   the separately approved Stripe-ingress profile. Never use `--fixture`
   to approve a real environment. Re-run the validator on the actual
   Coolify-resolved Compose before applying any routes; a renamed project,
   shared networking, automatic host exposure or unexpected routes are a
   blocker, not a reason to bypass the validator.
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
