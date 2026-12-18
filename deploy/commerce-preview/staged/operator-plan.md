# Protected synthetic preview, two phases with one dedicated state

This is an isolated, provider-off browse preview, not full checkout/marketing
preview or approval to deploy. Reuse the existing *stopped* dedicated commerce
preview application UUID, not the disposable native test resource. Both files
use exactly the same runtime core. Phase two only adds the production
storefront build. The ordinary full preview Compose, R2 verifier and release
gates remain separate and unchanged.

## Before either start

1. Verify the Git commit, the resource identity and destination in the
   existing dedicated project. Use root Base Directory `/`, enable **Raw Compose Deployment**, and use no custom
   start/build commands, no auto-deploy or PR deployments, no predefined destination network,
   no resource domains or provider actions. Record the precise application UUID
   and inventory protected projects/networks/volumes/database names. Managed
   Compose is not equivalent: do not use it for these stages. Confirm
   these dedicated UUID volumes are fresh, or checkpoint them and stop if their
   provenance is not known. Do not infer identity from the UI display name.
2. Use owner-controlled, fresh preview secrets: URL-safe PG credentials, app
   signing/commerce secrets and all Strapi secrets plus an independent private
   Meili master key. Set `COMPOSE_PROJECT_NAME` explicitly to the exact
   dedicated app UUID in **both build and runtime**. Coolify v4.7.11 Raw
   startup omits `--project-name` while its default build passes the app UUID;
   these must select the very same project for both phases or the state can
   split or collide. The Compose names have no fallback. Same credentials
   and app identities in both phases. Never
   bring stdout from a resolved model, token receipt, or credential into chat
   or source. The staged files ignore inherited real R2/payment/mail/OAuth
   settings, use inert storage endpoints and configure no Stripe module,
   worker, external webhook, or live carrier. Keep them off.
3. With exact checkout and the masked operator environment, render the actual
   effective Compose model **without** an explicit `--project-name`, as Raw
   startup does. Also verify the build render with the exactly matching UUID. A local root
   render is useful but does not establish real Coolify rewrites. Validate the
   actual normalized model before start. Both bridges must stay internal,
   volumes locally owned by the same project, and no ports, shared destination
   attachment, route labels or domain injection may appear. Raw may add only
   its three exact ownership labels on each service, bound to this app UUID. A plain source
   render can be passed privately, without saving secret JSON, for example:
   `verify.py <(docker compose --env-file "$ENV_FILE" -f docker-compose.commerce-preview-phase1.yml config --format json) "$INVENTORY"`.
   For phase two, add
   `--phase2 <(docker compose --env-file "$ENV_FILE" -f docker-compose.commerce-preview-phase2.yml config --format json)`.
   The same current secret inventory is used in both renders. The inventory
   contains only `dedicated_preview_uuid` and `excluded` arrays named
   `projects`, `networks`, `volumes`, `databases` for source checks.
   For the actual Coolify Raw render, add `--effective-raw` and copy
   `inventory.example.json` privately; record the observed saved settings
   and exact UUID, not expected placeholders. Check actual network and
   volume membership again after each start. Do not use the ordinary
   managed proxy network to make a failed Raw check pass. Record exact prior volume
   identities before changing phases. If native Coolify cannot reproduce
   the validated separation and project identity, stop; do not broaden
   networking or bypass deployment checks.

## Phase 1: bring the private core to health

- Select `/docker-compose.commerce-preview-phase1.yml` on that application.
  It does not require a storefront publishable key, CMS read token or a Meili
  client key. Ordinary start should run the exact core: Postgres, its one-time
  initializer, Redis, Medusa, CMS, and resource-bounded private Meili. Probe
  Medusa `/health` and `/app`, CMS `/_health` and `/admin/init`, protected internal
  Meili health and both DBs, using in-resource checks. Do not enable a public
  host just to do this.
- To bootstrap application records, use approved operator-only access to
  Medusa and CMS. Create a fresh CMS read-only token scoped to published
  preview content. Create/reuse **only** the preview AU sales channel, an AUD
  region with AU and the built-in system provider, and one unique, published
  fixture product `commerce-preview-smoke` with SKU `PREVIEW-SMOKE-001` and AUD
  price A$23. Give it preview inventory if necessary for display; do not
  configure shippable orders or use real addresses. On retry look up the exact
  handle/SKU/channel first and reuse the intended records; do not import the
  demo/production seed or run a bulk sync against an unknown catalogue. Link a
  fresh *publishable* Medusa key to exactly that sales channel. Prove the key
  sees the fixture product, not another environment's inventory. Record a
  single product ID/handle/SKU and a non-secret CMS page title before transition.
- Via the isolated Meili administrator, provision separate local capabilities:
  Medusa's writer only on preview indexes, and a browser key with **search
  only** on the intended preview product/category/brand/blog/public-document
  indexes. Preview Meili master key stays on its private service only. Store
  the keys as `PREVIEW_MEILI_WRITER_KEY` and `PREVIEW_MEILI_SEARCH_KEY`. Store
  the CMS read-only token as `PREVIEW_STRAPI_READ_TOKEN` (server-only) and the
  linked store key as `PREVIEW_MEDUSA_PUBLISHABLE_KEY`. Apply these settings
  without changing application UUID, credentials for existing databases, or
  volumes. Keep phase 1 until healthy with those values. Phase 1 initially
  intentionally skips indexing; request the existing Medusa Admin product
  sync only after verifying the database has only synthetic preview products.
  Verify the intended published fixture appears in the private `preview_products`
  index using the search-only key. This is a Meili permission/use check,
  not evidence of protected browser delivery.

## Phase 2: add the protected storefront

- Compare phase-one and phase-two resolved models with the verifier before
  starting. They must have the same core, data paths, UUID and identities;
  only the storefront can be added. The build receives the publishable store
  key and limited search key, not the CMS token, writer or master key. CMS
  uses the internal URL server-side. Meili is private; this source does not
  configure a public binding or expose an Admin interface.
- Switch only the Compose location to
  `/docker-compose.commerce-preview-phase2.yml` on the exact same application.
  Keep automatic deployment off. Before an authorized deploy, independently
  verify saved identity, Git SHA, configured paths and effective output.
  After starting, verify the same volume identities, the same Medusa/CMS
  records and the newly built storefront through internal health checks, with just the
  two approved internal bridges and no shared/proxy attachment on any state service.
- Only then configure/review a separate approved access path for the storefront.
  Browser accesses to store API and search must also remain tester-only;
  protect the exact storefront API surface and approved search operations
  rather than exposing the backend Admin, search Admin or direct origins.
  No public ports on the Compose resource and no blanket bypass of the Access
  policy. If the selected proxy cannot operate on the intended preview app
  bridge without opening or sharing state, stop. Check allowed tester
  storefront / product page, price, no AI, and normal unauthenticated denial.
  Browser catalogue/search remains unverified until the search request works
  through that protected route. Keep CMS Admin private; omit physical media
  from this smoke. Do not claim Stripe, shipping, checkout, mail, R2, OAuth or
  promotions are operating.

## Rollback and isolation

Remove reviewer routing if needed, select phase 1 on the same UUID and start
that known model. Remove the storefront container if the orchestrator retains
it as an orphan; do not delete volumes, reinitialize databases, run a broad
prune, or attach any disposable fixture data. Preserve the actual preview
store key and CMS records. Moving onward to the separate full provider-enabled
configuration requires its own exact preflight and authorizations, not a
phase-2 success assertion.

## Reproduce locally

Set `COMPOSE_BINARY` to the official standalone renderer or use
`docker compose`; run `assemble.py --check` and `test_transition.py`
from this directory. The latter checks a same-UUID add-only service diff,
both include/flattened paths, raw vs build project identity, Raw ownership labels,
credential separation and rejection of
protected state, changed credentials, port publication and live-provider
inputs. These commands use synthetic values only.
