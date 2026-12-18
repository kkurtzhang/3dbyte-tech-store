"use strict"

const dns = require("node:dns").promises
const net = require("node:net")

const DESTINATION = "api.stripe.com"
const PORT = 443
const MAX_CONNECTIONS = 24
const denied = new net.BlockList()
for (const [prefix, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
]) denied.addSubnet(prefix, bits, "ipv4")

function isPublicIPv4(address) {
  return net.isIPv4(address) && !denied.check(address, "ipv4")
}

/** Fixed-target TCP relay. TLS and certificate verification stay in Stripe's SDK. */
function createStripeRelay(resolve4, connect = net.createConnection) {
  return net.createServer({ pauseOnConnect: true }, (downstream) => {
    let upstream
    const stop = () => { downstream.destroy(); upstream?.destroy() }
    const deadline = setTimeout(stop, 5000).unref()
    downstream.once("close", () => { clearTimeout(deadline); upstream?.destroy() })
    downstream.once("error", stop)
    downstream.setTimeout(15000, stop)
    void (async () => {
      try {
        const results = await resolve4(DESTINATION)
        if (downstream.destroyed) return
        if (!Array.isArray(results) || !results.length || !results.every(isPublicIPv4)) return stop()
        upstream = connect({ host: results[0], port: PORT, family: 4 })
        upstream.once("error", stop)
        upstream.once("close", () => downstream.destroy())
        upstream.setTimeout(15000, stop)
        upstream.once("connect", () => {
          clearTimeout(deadline)
          downstream.pipe(upstream)
          upstream.pipe(downstream)
        })
      } catch { stop() }
    })()
  })
}

if (require.main === module) {
  // Using Docker's built-in resolver here would resolve the local alias back
  // to the relay. Use an independently approved recursive IPv4 DNS server.
  const address = process.env.PREVIEW_STRIPE_API_RESOLVER
  if (!net.isIPv4(address) || address.startsWith("127.") || address.startsWith("169.254.") ||
      address === "0.0.0.0") throw new Error("Approved Stripe API DNS resolver required")
  const resolver = new dns.Resolver({ timeout: 1500, tries: 2 })
  resolver.setServers([address])
  const relay = createStripeRelay(name => resolver.resolve4(name))
  relay.maxConnections = MAX_CONNECTIONS
  relay.listen(PORT, "0.0.0.0")
}
module.exports = { createStripeRelay, isPublicIPv4 }
