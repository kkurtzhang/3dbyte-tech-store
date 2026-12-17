# Optional private Raw Stripe webhook transport

This is an opt-in transport component, not a deployment or a provider change.
Exact review base: `1734414b829037d4d18cc7407a4b9985dc800e1e`.
The browse and cart-only Compose entrypoints are unchanged. The standalone
`docker-compose.commerce-preview-webhook.yml` wrapper builds from the cart
review levels, adding only the `preview-stripe-ingress`-profiled service and
one runtime signing-file reference. It does not turn on Medusa's Stripe
provider, browser checkout, Stripe API egress, or workers. Do not expose
this provider-off wrapper to Stripe. A separately verified, provider-enabled
Sandbox model can append this same fragment. The profile remains off unless
the scoped operator explicitly enables it.

## Prepare the exact isolated transport

1. Verify the dedicated Raw application's exact UUID, source, app and
   ingress bridges, prior model, and rollback identity. Both
   `preview_ingress` and `preview_apps` must remain internal and project-owned.
   The gateway attaches only to those two bridges. The connector itself still
   has no app or state bridge access. No host ports (including 8091),
   shared/default proxy bridge, database or state bridge, gateway egress,
   Docker socket, other secrets, domain injection, or other published
   services are allowed.
2. Record the independently reviewed official Node 22.22.1 Alpine ARM64
   digest in `PREVIEW_STRIPE_GATEWAY_IMAGE`. Bind the same exact reviewed
   commit's gateway script read-only. Verify the actual app checkout path
   and recorded file identity before start; use the full candidate identity
   rather than the running browse environment's commit or a mutable branch.
3. Use only the endpoint signing secret from the isolated Sandbox account.
   It must match the one Medusa will use. Do not enter a live key, a reused
   preview key, or the Stripe API key here. From the operator's secret
   store, keep the value in an owner-only regular file (mode 0400, host
   mapped UID for gateway user 1000) whose path ends in
   `/<exact-app-uuid>/stripe-sandbox-webhook.secret`. Set
   `PREVIEW_STRIPE_WEBHOOK_SECRET_FILE` to that path only. Use stat to verify
   file owner and mode without reading it into output. The gateway receives
   only that read-only mount, not the Stripe API key. No secret value, event
   body, signing header, raw resolved model, or owner credential should go
   into git, logs, chat, or screenshots. Missing, unsafe or malformed
   signing file prevents the guarded mode from listening.
4. Render the already accepted baseline and full resolved model in the
   actual Raw environment for the same UUID. Pass the additional nonsecret
   fields `approved_gateway_image` and `observed_raw_checkout_directory`
   alongside `dedicated_preview_uuid` to `verify_stripe_webhook.py`.
   Its delta test does not replace the baseline's independent configuration
   and provider preflight. Preserve private descriptor/process substitution
   practices rather than saving rendered secrets. Validate effective start
   and build config, jointly proving labels and network membership. Verify
   the omitted profile does not create a listener. An actual application
   must not use a local synthetic model as authorization evidence.

## Exact Cloudflare route (only after separate operator approval)

- Hostname: `commerce-preview-hooks.3dbytetech.com.au`.
- Sensitive, case-exact Tunnel path regex
  `^/hooks/payment/stripe_stripe$`; origin
  `http://stripe-ingress:8091` on the same dedicated connector's private
  ingress bridge. Use only the exact hook hostname as its origin Host
  header; do not change the storefront rule. Keep catch-all
  `http_status:404`. Do not route this hostname to Medusa, storefront, or
  CMS. Keep the entire customer review hostname protected by its existing
  named-reviewer Access policy. This is one Stripe-to-service hook route,
  never a general Access bypass or a rule on the storefront host.
- Block wrong methods, hosts and paths at the edge, and use the current
  official [Stripe webhook sender IPs](https://docs.stripe.com/ips#webhook-notifications)
  (not Stripe API destination IPs) as a separate defense, with bounded edge
  rate limits and alerts. Verify the method rule is POST only; application
  code rejects queries, suffixes, wrong Host and invalid signatures again.
  Disable cache and any body rewrite for this path. The transport sends
  the untouched Stripe signature and exact body bytes to fixed internal
  `http://medusa:9000/hooks/payment/stripe_stripe`; no caller headers,
  destinations, or upstream body are echoed. Capture only generic
  outcomes. Confirm the effective managed Tunnel/WAF policy actually
  matches this exact URL before use.
- This guarded Raw mode verifies HMAC-SHA256 against the received bytes,
  checks delivery timestamp freshness (five minutes either side, use
  synchronized clocks), and requires the verified event's
  `livemode` field to be false. Native Stripe provider signature validation
  in Medusa remains required and receives the original input. Do not weaken
  either check to support artificial fixture messages. See Stripe's
  [webhook signature guidance](https://docs.stripe.com/webhooks#verify-events).

## A 2xx must not clear the payment gate

In Medusa 2.15.5, the stock hooks POST emits the payment webhook event
and returns 200 before the asynchronous subscriber interprets or acts on
it. The Raw gateway's HMAC authenticates the incoming request before
enqueue; a 2xx is still transport/queue acceptance, not proof of Medusa
processing, payment capture, or order placement. Trace the native
payment subscriber and the resulting workflow and order at exact release
identity. `server` alone is not an acceptable worker validation. See
[Medusa's deployment guidance](https://docs.medusajs.com/resources/troubleshooting/subscribers/not-working).

For the small isolated Sandbox, separately review one Medusa instance
configured `shared`, including provider-off guards on its unrelated
scheduled jobs. If using a separate `worker` with a server, explicitly verify
the same isolated durable queue/workflow engine and state; a process-local
event bus cannot deliver to another process and should not be mistaken for
the Redis event bus merely because `REDIS_URL` is set. This wrapper changes
neither worker mode nor event-bus configuration. An operator must prove
worker readiness, isolated Stripe HTTPS API reachability, and correct
Sandbox signing account before a route is allowed. Verify one signed
Sandbox payment reaches one order with matching payable/receipt, a
non-returning browser still leaves an auditable processed payment, and
provider retry/redelivery does not create a second order. Missing or
bad signatures and non-Sandbox input should queue nothing. Do not pass
this release gate on local tests or a Stripe Dashboard 200 alone.

## Roll back

Disable the exact Sandbox endpoint delivery and remove the exact hooks
route before disabling `preview-stripe-ingress`. Stop just the dedicated
gateway. Restore the independently approved prior Raw source/configuration
and storefront protection; verify Medusa and normal review health. Retain
all private volumes and queued-event evidence. Verify the exact route and
gateway are absent, and retire/rotate the dedicated signing file/access
through the operator process if needed, without touching other signing
secrets. Never delete state or change AI staging/production. Test any
credential rotation with the same correctly paired Sandbox endpoint;
recreate the gateway container to rebind an atomically replaced signing
file, and verify its unchanged route policy before re-enabling deliveries.

## Run local checks

Run `python3 deploy/commerce-preview/staged/test_stripe_webhook_delta.py`
and `node --test deploy/commerce-preview/tests/stripe-ingress.test.cjs`
with loopback only. These validate the synthetic normalized model shape
and ordinary transport and signature decisions, not actual Docker
networking, the live Cloudflare model, or a genuine Stripe payment.
