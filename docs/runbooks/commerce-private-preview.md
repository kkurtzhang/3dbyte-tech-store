# Private commerce preview preflight

The preview is a **new** Coolify Compose resource for the reviewed commerce
candidate, not a promotion of the AI staging stack. Configure and validate
this separately; do not deploy without release approval or enable auto-deploy
for a draft branch. Keep `store.staging.3dbytetech.com.au` and its AI/data
unchanged. Bringing selected commerce changes to staging and any later public
cutover each follow the separate sign-off in
[commerce-only launch](../../deploy/environments/commerce-only.md).

1. **Pin the candidate and recovery identities.** Record reviewed Git SHA
   and immutable versions for storefront, Medusa (server and matching
   worker), Strapi, and stateful services; do not treat #276's test-framework
   commit as a deployed version. Record the prior restore target/app digests.
   Use Coolify's runtime `STOREFRONT_RELEASE_SHA=$SOURCE_COMMIT` and do not
   shadow `SOURCE_COMMIT`. Check the [paired rollback runbook proposed in #277](https://github.com/kkurtzhang/3dbyte-tech-store/pull/277/files).
2. **Establish isolation before URLs.** Assign only the new resource a unique
   Compose project/network/volume name (e.g. `3dbyte-commerce-preview`). Use
   a fresh internal PostgreSQL 16/pgvector cluster and separate Medusa and
   Strapi DBs, independent persistent Redis and namespaces, and isolated
   Meilisearch host with scope-limited backend/CMS write keys and storefront
   read key. Use a dedicated preview bucket with preview credentials, separate
   `medusaUpload/` and `strapiUpload/` prefixes, and separate backup location.
   Do not expose the whole bucket on a public asset domain: only approved
   catalogue assets should use a controlled delivery path, and private
   entitlement files must not be readable without a valid signed request.
   Use synthetic catalogue, addresses and accounts; no customer snapshots,
   no staging data import. Check paired recovery and actual provider
   retrievability before asking for a cutover.
3. **Set the preview modes.** Use `APP_ENV=commerce-preview` with release
   `NODE_ENV=production`, `COMPOSE_PROFILES=` (no local MailDev profile),
   `ORDER_EMAILS_ENABLED=false`, `MAILDEV_ENABLED=false`,
   `KARRIO_TEST_MODE=true`, `ADDRESS_REINDEX_ENABLED=false`,
   `ADDRESS_MANUAL_REINDEX_ENABLED=false`,
   `PRODUCT_DOCUMENT_SYNC_ENABLED=false`,
   `KNOWLEDGE_REFERENCE_INDEX_ENABLED=false`,
   `CUSTOMER_ACCOUNT_CONSOLIDATION_MODE=off`, and
   `CUSTOMER_GOOGLE_AUTO_LINK_ENABLED=false`. Leave `FILAMENT_BULK_CATALOG`
   blank initially, with no approved offer assumed. Do not supply AI/DeepSeek
   or Langfuse keys. Supply unique strong runtime secrets, exact preview CORS
   origins and current preview build-time (public) URLs/keys. Leave
   `NEXT_PUBLIC_STRAPI_READ_TOKEN` blank; use the runtime
   `STRAPI_READ_TOKEN` if necessary and explicitly publish only intended
   test catalogue content. Leave Resend keys/from unset. Preview mail uses
   no-delivery transports; email receipt, enrollment verification, password
   reset and CMS invites are **not delivery tests**. Use a reviewed synthetic
   account/login fixture or preview-only Google tester. Do not print raw
   Compose config, provider keys, grant material or cookies in evidence.
4. **Protect test access and providers.** Put the planned
   `commerce-preview.3dbytetech.com.au` storefront and separate preview
   backend/CMS origins behind tester access before any service is reachable.
   Keep admin, OAuth, datastore and search policy distinct from staging;
   browser-visible search/assets must work for testers without anonymous
   access to private data. Verify unauthorized visitors hit the access gate;
   inspect the allowed preview response for noindex/canonical/sitemap.
   `noindex` is not access control. Keep carrier calls on isolated test service
   or use configured synthetic/flat shipping; no labels or real quotes.
   Use an independent Stripe Sandbox, its paired publishable and restricted
   test key (minimum permissions supported by the integration), and its
   own webhook signing secret. Route only the sandbox webhook to the intended
   Medusa payment provider handler with the existing signature validation.
   Confirm Stripe can reach it without granting anonymous access to Admin
   or the entire preview. Configure a separate Google testing OAuth client
   and tester allowlist, with the exact authorized storefront callback
   `https://commerce-preview.3dbytetech.com.au/auth/google/callback`;
   its server secret never becomes a `NEXT_PUBLIC_*` variable. If a
   provider/access policy cannot meet least access, keep that gate red.
5. **Verify after a separately approved preview start.** From allowed
   access, require storefront `/api/health` reports the pinned SHA, Medusa
   `/health`/Admin and worker, Strapi `/admin/init`, and scoped search and
   signed media health. Verify no assistant UI; run the existing ordinary
   storefront assertions for 404 on the assistant and support-ticket API
   paths, not just the home page. Confirm separate DB names and inventory,
   app/browser TLS and a valid storage reference. Exercise a published AU/AUD
   test bundle, exact options/SKU and totals, order confirmation, simple and
   mixed shipping including no-quote fallback, guest cart after checkout
   details, signed-in handoff, Google callback/cookies, Stripe sandbox
   authentication/return/retry and signed webhook delivery. Assert one order
   and matching payable/test payment/order/receipt totals. No real card or
   actual email. If desired, a separate preview-only synthetic 5/10 offer
   can exercise both thresholds, declines/decreases, exclusions and highest
   tier; [launch offer preparation](../../deploy/environments/filament-mix-and-match.md)
   is not live activation approval.

Stop on a deployment identity mismatch, missing paired recovery evidence,
shared state/keys, unavailable sandbox webhook, outbound email, AI presence,
or discrepancy in order/payment totals. Retain exact evidence and prior
configuration for rollback. None of these instructions authorize creating
resources, sharing credentials, updating DNS, deploying, or merging.
