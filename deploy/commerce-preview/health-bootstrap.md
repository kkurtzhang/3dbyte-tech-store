# Disposable internal health bootstrap

This separate model is a lower gate. It does not make the store preview
available to a browser or prove payment, catalogue, media, migration rollback
or checkout. Never repoint the stopped full preview application to this file.

1. After approval, start a **fresh disposable** Coolify Compose Git application
   on the same architecture, Base Directory `/`, Compose Location
   `/docker-compose.commerce-health-bootstrap.yml` and the exact independently
   reviewed bootstrap commit. No domains, autodeploy, shared destination
   network, registry upload, external volume or inherited env. Record the
   dedicated UUID and verify it is not the preview, staging, or live UUID.
2. Supply only fresh, ephemeral fixture secrets in the resource's secret
   store. The full harmless model can be rendered with only the settings
   enumerated in `tests/verify-health-bootstrap.py`: Postgres credentials,
   Medusa signing and internal secrets, all required Strapi signing salts and
   encryption values, and a standalone Meili master key. Use URL-safe Postgres
   credentials for the composed DSN and distinct sufficiently long random
   secrets elsewhere; supply Strapi's expected comma-separated app keys and
   encryption-key format. Do not set actual catalog/CMS, R2, Stripe, Google,
   Karrio or mail keys. A Meili master key goes to the Meili container only;
   this health fixture does not exercise indexing or search. Medusa has a
   fixed non-secret constructor sentinel and skips all index startup loaders
   in this mode. It is not a search key. Never configure a Meili master key
   on either app.
3. Verify the actual normalized Coolify output resolves only the six
   bootstrap services and the UUID-owned, internal-only bridge and volumes.
   Compare to the synthetic check with the official Compose renderer. No
   injected proxy routes, external attachments or host ports. Since the
   model contains no storefront, worker or payment ingress, its ordinary
   start does not interpolate storefront keys or start those services.
   If Coolify cannot preserve that topology, stop; do not weaken the full
   preview preflight or enter fake storefront keys. A constrained local-host
   operator may run the same exact file in an independently named project
   only after authorization and the same isolation checks.
4. Once database init completes, use Coolify's internal tooling or the
   same Compose invocation targeting specific containers to run the
   ordinary local health checks: `pg_isready` in Postgres, `redis-cli ping`
   in Redis, Meili's health check on port 7700, Medusa's loopback
   `/health` and private Admin `/app`, and CMS's loopback
   `/admin/init`. Verify the bootstrap logs show migrations completed and
   health endpoints are ready. Do not enable a proxy solely to test health.
5. Do **not** transfer any volume, DB state, signing keys or temporary
   credential from this disposable fixture into full preview. Verify the
   actual full model separately. In the real, isolated preview DB, repeat
   this synthetic setup through protected Admin after service health:
   create a dedicated AU sales channel and AUD region; use only system
   test/manual payment at first; create one in-stock synthetic product
   linked to that sales channel (record its fixture SKU), and create/link a
   fresh publishable API key to that same channel. Create a fresh scoped CMS
   read token there, too; never use real customer data, staging keys or the
   default sample catalogue seed. Apply the final preview publishable key
   as a storefront build input and keep the CMS token server-only. Retest
   the scoped storefront; later enable genuine Stripe Sandbox only after
   the separate checkout and access gates. Cleanup of the disposable
   bootstrap project is a separate action.
