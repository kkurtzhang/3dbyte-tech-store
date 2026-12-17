# Private Stripe sandbox code candidate

This is a review source, not a network or deployment approval. The existing
`docker-compose.commerce-preview-review.yml` remains provider-off. The new
`docker-compose.commerce-preview-sandbox.yml` adds one explicit, limited
payment delta on the same dedicated project. Its two internal bridges stay
internal: it does not create egress, a public endpoint, routes, or a Stripe
account/webhook. The existing audited gateway is unchanged.

Render and check the exact provider-off snapshots first. Pipe the candidate
model to `verify_sandbox.py phase1.json phase2.json browse.json review.json
inventory.json` on stdin; do not print or save a model containing secret
values. Separately verify the effective Coolify model and rollback pin. The
only allowed delta is the enable flag, a matching publishable test key in the
storefront build/runtime and Medusa runtime, and the test server key and
endpoint signing secret in Medusa runtime. A partial or mismatched build does
not admit the four payment actions or return GET. No provider keys belong in
the storefront build except the sandbox publishable key.

**Before a hosted test:** confirm the approved Stripe Sandbox account and that
all three values belong to that exact sandbox/endpoint. Prefix checks cannot
prove account or webhook-secret pairing. Use a least-privilege sandbox server
key. Approve scoped Stripe API egress and reuse the existing externally
reviewed gateway for only the signed webhook path. Keep whole-host Access on
the storefront; add only the exact `GET /checkout/confirmation` path to the
sandbox tunnel allowlist without opening any direct Medusa route. Verify
sensitive query redaction in platform and proxy logs. Do not import production
data or activate live payment methods. Prove success, decline, redirect, guest
receipt, repeat delivery/return and webhook-first recovery with Stripe
Sandbox only; also verify signed public ingress and event processing independent
of browser return. Retain provider-off review on any incomplete gate.

No staging, public store, live DNS, payment account configuration, real charge,
carrier account, or credentials are changed by this candidate.
