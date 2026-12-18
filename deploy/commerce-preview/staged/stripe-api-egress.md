# Narrow outbound access for the private Stripe sandbox

This optional source overlay is not approval to deploy or to change host
firewalls. It does not change the existing no-provider or signed-webhook
profiles. Use only for the dedicated Stripe Sandbox and preview volumes.

The dedicated internal network resolves the exact hostname
`api.stripe.com` to a TCP relay for Medusa only. The relay has a separate
egress bridge and opens sockets to the independently resolved public IPv4
addresses for `api.stripe.com:443` only. The relay forwards TLS bytes without
terminating TLS, no generic HTTP proxy or routes are introduced, the Stripe
SDK still validates the Stripe hostname and certificate, and the relay does
not receive keys, publish ports or join the database/browser networks.
The privacy/security boundary is the two dedicated bridges, fixed-target
relay and provider test keys, not a change to the host's global proxy.

Supply an independently approved IPv4 recursive DNS resolver reachable from
the egress bridge. Do not select Docker's loopback resolver, any link-local
address, or a resolver presented by an unverified third party. That lookup
should not use the internal alias. Use a verified ARM64 Node release image
pinned by digest. No key, payload, card detail or DNS account credential
belongs in the relay environment. This TCP relay does not prove which test
account Medusa's keys belong to.

Render the base sandbox and egress candidate with the exact Coolify Raw
project identity in operator-controlled memory. Run the ordinary sandbox
verifier against the base sandbox, then pipe candidate JSON into
`verify_stripe_api_egress.py <private-base-model> <exact-checkout-root>`. Do
not save or display models containing secrets. Keep Medusa off all external
bridges and keep all public routes, Access settings and ports unchanged.

Before enabling any hosted test payment, verify the actual internal DNS
alias from the Medusa container, HTTPS handshake with normal certificate
validation, a scoped sandbox account identity using an operator-held key,
and no connection to a different destination from that app. Check exact
webhook origin, synchronous authentication and asynchronous worker processing
separately. Roll back to the provider-off Compose and remove the relay on
any mismatch. Use disposable state for initial rehearsal only.
