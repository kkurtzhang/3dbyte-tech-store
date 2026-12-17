# Optional same-host, read-only preview for named reviewers

This is a separate, review-only extension to the unchanged #279 Phase 1 / Phase 2
models. It does not authorize a start, a deploy, an Access or DNS change, or
the creation of credentials. Use only the existing dedicated preview app UUID
on a separately authorized start. No other app, shared proxy, host ports,
real checkout, email, OAuth, carrier, product media or promotion is needed.
This overlay retains the existing fresh, server-only CMS reader for Phase 2;
a tokenless/CMS-less preview is a different, unverified mode.

**Path:** named reviewer → Cloudflare Access → protected private Tunnel →
dedicated outbound connector → storefront. Only these two containers share
the private ingress bridge; only the connector joins its dedicated egress
bridge. CMS, Medusa, PostgreSQL, Redis and Meilisearch do not join either new
bridge. Do not connect any service to the shared proxy, publish a container
port, or expose a raw service hostname. The storefront routes only
`GET /store/products` (fixed autocomplete projection) and
`POST /indexes/preview_products/search` (bounded read-only search) to fixed
internal origins. It does not forward customer/Access cookies, inbound bearer
credentials, redirects or upstream error bodies. Regular page rendering keeps
internal origins. The preview shell links to ordinary search instead of a command dialog. Shop
opens the same search results. The fixture product displays a sample price
with no purchase controls; checkout, account, orders, all normal Server Action POSTs, media
optimization except the local logo, and other service APIs are outside this
browse mode.

## Preflight and approved operator steps

1. Complete #279's internal checks first. Use synthetic catalogue records
   only, the linked preview channel/store key, private `preview_products` index
   and an independently tested search-only key. Do not paste the CMS or
   connector token into source, logs, chat, or resolved Compose output.
   An operator must independently verify the actual project UUID, recorded
   inventory, saved Raw settings, chosen immutable connector version/digest,
   and token-file path. This plan does not assume any of these are available.
2. Render all three models with the same owner-held preview environment and
   the same app UUID, using both actual Raw startup and build paths. Check
   phase 1 → phase 2 with the original verifier, and then use:
   `verify_browse.py PHASE1.json PHASE2.json BROWSE.json INVENTORY.json --effective-raw`.
   Use process substitution/private descriptors as in the #279 operator
   plan, never a saved deployment JSON with secrets. Select the optional
   `docker-compose.commerce-preview-browse.yml` only once the intended build
   and startup render agree. The opt-in storefront health check probes its
   local browse shell; the public API health route remains unavailable.
   Storefront browser environment values are baked
   into the build; restart without rebuilding does not change them.
3. If separately authorized, configure one **self-hosted Access application
   for the entire exact preview hostname**, before publishing a Tunnel route
   or DNS. Use the approved Google IdP, exact named reviewer addresses only,
   a short session, no Bypass and no alternate hostnames or broader overlapping
   allow policies. Bypass content caching for the entire preview hostname. At
   the dedicated tunnel, require **Protect with Access** using the exact
   team and this application's audience. The connector explicitly enables
   path normalization with `--disable-path-normalization=false` before
   `run`; verify this command in the effective model and read back the
   saved Access routing configuration. Use only tunnel-scoped,
   owner-controlled credentials.
   Store the token in a runtime-only file ending in
   `/<exact_app_uuid>/cloudflared.token`. Confirm only the intended connector
   UID 65532 and operators can read the file (without displaying it). A file
   with mode `0400` owned by the host-mapped connector UID is sufficient.
   Check ownership and mode with `stat`, not with a content read. Compose
   uses the host file's permissions for a file-backed secret; do not relax
   them to world-readable. The rendered model holds only a path, never contents. Verify the
   connector can resolve the protected origin and that any egress policy
   permits Cloudflare Tunnel and Access verification endpoints. No inbound
   opening is needed.
4. The only configured origin is `http://storefront:3000`. Restrict matching
   routes on that hostname to `/`, `/shop`, `/search`,
   `/products/commerce-preview-smoke`, local shell assets
   (`/_next/static/`, local brand/favicons and local-logo image rendering),
   `/store/products`, and `/indexes/preview_products/search`. Protect each
   accepted route with the same Access audience and terminate unmatched
   paths with a 404; do not accept 404 as proof that Access worked.
   The storefront proxy enforces these paths and allowed methods again.
   Preserve the public host and HTTPS forwarding scheme. Do not configure
   public API/Meili/CMS/media hosts, TCP ingress, raw service routing, or a
   generic fallback to a second origin. If the provider UI cannot express
   the scoped policies/routing, stop rather than widening the path.
5. Before any link is shared, test a clean unauthenticated browser and a
   non-reviewer, then a named reviewer. Unauthenticated storefront, product
   API, and search should not return protected content even if previously
   cached. Confirm the named tester can open the product title and fixture
   A$23 price, sees the non-purchase notice, types the fixture into ordinary
   autocomplete, opens `/search?q=fixture`, and gets actual browser Meili
   facet HTTP (not server-side success alone). Verify browser requests and
   responses contain no writer/master/CMS credentials or direct origins.
   Verify no checkout, account, cart writes, CMS/admin, search administration,
   order, assistant, webhook or direct host route. The command-palette and
   other interactive features using generic Server Actions are deliberately
   out of scope. Record expected denial as well as positive results. Inspect
   actual network members and absence of host ports after start.

## Rollback

Remove the exact preview Tunnel route first; stop just its dedicated
connector. Restore the previous internal phase model on the same app UUID
and verify the original stores/volumes and internal health. Remove only any
orphaned storefront/connector containers explicitly owned by this resource.
Do not delete state, reinitialize, rotate shared credentials, change staging
or production, or run broad prune. If applicable, revoke the preview tunnel
token through the authorized owner flow. External Access/Tunnel, real OAuth,
Stripe, shipping and full checkout still require separate validation.

## References and local checks

- [Cloudflare Access public applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
- [Cloudflare Tunnel path normalization](https://developers.cloudflare.com/changelog/post/2026-10-22-cloudflared-path-normalization/)
- [Cloudflare Tunnel origin and Access settings](https://developers.cloudflare.com/tunnel/reference/origin-parameters/)
- [Cloudflare Tunnel firewall destinations](https://developers.cloudflare.com/tunnel/configuration/)
- [Compose isolated networks](https://docs.docker.com/reference/compose-file/networks/)

From this directory, use the checksum-verified Compose v2.40.3 renderer with
`COMPOSE_BINARY=... python test_browse_compose.py`, and the pinned Node
`node --experimental-strip-types --test test_browse_routes.mjs`. These test a
synthetic resolved model and the two request shapes/browse gate. The focused
storefront `page-config.test.ts` tests the product preview presentation and
normal storefront behavior.
