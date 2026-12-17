"use strict"

const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const net = require("node:net")
const { once } = require("node:events")
const { test } = require("node:test")
const { createStripeRelay, isPublicIPv4 } = require("./stripe-api-egress.cjs")

async function ready(server) {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return server.address().port
}

test("private, special use and metadata addresses are rejected", () => {
  for (const candidate of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.0.2.1", "224.0.0.1", "::1", "api.stripe.com"])
    assert.equal(isPublicIPv4(candidate), false, candidate)
  assert.equal(isPublicIPv4("8.8.8.8"), true)
})

test("only fixed Stripe DNS and destination are used; opaque payload passes unchanged", async t => {
  const upstream = net.createServer(s => s.on("data", b => s.write(b)))
  const upstreamPort = await ready(upstream)
  t.after(() => upstream.close())
  const resolution = [], dials = []
  const relay = createStripeRelay(async name => {
    resolution.push(name)
    return ["8.8.8.8"]
  }, target => {
    dials.push(target)
    return net.createConnection({ host: "127.0.0.1", port: upstreamPort })
  })
  const relayPort = await ready(relay)
  t.after(() => relay.close())
  const client = net.createConnection({ host: "127.0.0.1", port: relayPort })
  t.after(() => client.destroy())
  const bytes = Buffer.from([0, 22, 255, 34, 1])
  client.write(bytes)
  const [reply] = await once(client, "data")
  assert.deepEqual(reply, bytes)
  assert.deepEqual(resolution, ["api.stripe.com"])
  assert.deepEqual(dials, [{host:"8.8.8.8",port:443,family:4}])
})

test("ambiguous DNS results fail closed before any dial", async t => {
  let calls = 0
  const relay = createStripeRelay(async () => ["8.8.8.8", "169.254.169.254"], () => { calls++ })
  const port = await ready(relay)
  t.after(() => relay.close())
  const client = net.createConnection({ host:"127.0.0.1", port })
  t.after(() => client.destroy())
  await once(client, "close")
  assert.equal(calls, 0)
})

test("only the bare relay reaches the egress bridge; no secret, volumes, or host ports are added to Medusa", () => {
  const cfg = JSON.parse(readFileSync(require.resolve("./stripe-api-egress.json"), "utf8"))
  const relay = cfg.services["stripe-api-egress"]
  assert.deepEqual(cfg.services.medusa, { networks: ["preview_stripe_api"] })
  assert.deepEqual(relay.networks.preview_stripe_api.aliases, ["api.stripe.com"])
  assert.equal(cfg.networks.preview_stripe_api.internal, true)
  assert.equal(cfg.networks.preview_stripe_api_egress.internal, false)
  assert.equal(relay.ports, undefined)
  assert.deepEqual(Object.keys(relay.environment), ["PREVIEW_STRIPE_API_RESOLVER"])
  assert.equal(relay.volumes[0].read_only, true)
  assert.equal(relay.volumes[0].bind.create_host_path, false)
})

test("TLS verification stays end-to-end and rejects the wrong certificate name", async t => {
  const fs = require("node:fs")
  const { join } = require("node:path")
  const { tmpdir } = require("node:os")
  const { execFileSync } = require("node:child_process")
  const tls = require("node:tls")
  const path = fs.mkdtempSync(join(tmpdir(), "stripe-egress-fixture-"))
  t.after(() => fs.rmSync(path, { recursive: true, force: true }))
  const key = join(path, "fixture.key")
  const cert = join(path, "fixture.pem")
  execFileSync("openssl", ["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj",
    "/CN=api.stripe.com","-addext","subjectAltName=DNS:api.stripe.com","-keyout",key,"-out",cert],{stdio:"ignore"})
  const ca = fs.readFileSync(cert)
  const target = tls.createServer({ key: fs.readFileSync(key), cert: ca }, socket => socket.on("data", data => socket.write(data)))
  const targetPort = await ready(target)
  t.after(() => target.close())
  const relay = createStripeRelay(async () => ["8.8.8.8"], () => net.createConnection({ host:"127.0.0.1", port:targetPort }))
  const relayPort = await ready(relay)
  t.after(() => relay.close())
  const verified = tls.connect({host:"127.0.0.1",port:relayPort,servername:"api.stripe.com",ca})
  t.after(() => verified.destroy())
  await once(verified, "secureConnect")
  assert.equal(verified.authorized, true)
  verified.write("sandbox-fixture")
  const [data] = await once(verified, "data")
  assert.equal(data.toString(), "sandbox-fixture")
  const wrong = tls.connect({host:"127.0.0.1",port:relayPort,servername:"other.example",ca})
  t.after(() => wrong.destroy())
  const [error] = await new Promise(resolve => wrong.once("error", err => resolve([err])))
  assert.equal(error.code, "ERR_TLS_CERT_ALTNAME_INVALID")
})
