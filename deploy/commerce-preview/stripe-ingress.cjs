'use strict'
const http = require('node:http')
const { createHmac, timingSafeEqual } = require('node:crypto')
const { constants, openSync, closeSync, fstatSync, readFileSync } = require('node:fs')
const HOST = 'commerce-preview-hooks.3dbytetech.com.au'
const PATH = '/hooks/payment/stripe_stripe'
const MAX_BODY = 1024 * 1024
const SANDBOX_SIGNATURE_FILE = '/run/secrets/preview_stripe_webhook_signing'
const MAX_CLOCK_SKEW_SECONDS = 5 * 60

// Raw Sandbox ingress verifies before the Medusa route can enqueue. Keep the
// original bytes and header untouched for Medusa's independent verification.
function isVerifiedSandboxEvent(payload, signature, secret, now) {
  let timestamp
  const signatures = []
  for (const part of signature.split(',')) {
    const [version, value, extra] = part.trim().split('=')
    if (extra !== undefined || !value) return false
    if (version === 't') {
      if (timestamp !== undefined || !/^\d{10}$/.test(value)) return false
      timestamp = value
    } else if (version === 'v1') {
      if (!/^[a-f0-9]{64}$/i.test(value) || signatures.length >= 8) return false
      signatures.push(Buffer.from(value, 'hex'))
    }
  }
  if (!timestamp || !signatures.length || Math.abs(now() / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return false
  const digest = createHmac('sha256', secret).update(timestamp + '.').update(payload).digest()
  let verified = false
  for (const value of signatures) verified = timingSafeEqual(value, digest) || verified
  if (!verified) return false
  try { return JSON.parse(payload.toString('utf8'))?.livemode === false }
  catch { return false }
}

function readSandboxSigningSecret() {
  const fd = openSync(SANDBOX_SIGNATURE_FILE, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const metadata = fstatSync(fd)
    if (!metadata.isFile() || metadata.size > 512 || (metadata.mode & 0o077) !== 0) throw new Error()
    const secret = readFileSync(fd, 'utf8').trim()
    if (!/^whsec_[A-Za-z0-9_-]{16,256}$/.test(secret)) throw new Error()
    return secret
  } finally {
    closeSync(fd)
  }
}

function handler({ upstreamHost = 'medusa', upstreamPort = 9000, sandboxSecret, now = Date.now } = {}) {
  return function (req, res) {
    const reply = (status) => { res.writeHead(status, { 'cache-control': 'no-store' }); res.end() }
    if (req.headers.host !== HOST || req.url !== PATH) return reply(404)
    if (req.method !== 'POST') return reply(405)
    const signature = req.headers['stripe-signature']
    if (typeof signature !== 'string' || !signature || signature.length > 4096 ||
        req.headers['content-type']?.split(';')[0].toLowerCase() !== 'application/json') return reply(400)
    const length = req.headers['content-length']
    if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY)) return reply(413)
    let size = 0, TooLarge = false
    const parts = []
    req.on('error', () => { if (!res.headersSent) reply(400) })
    req.on('data', (chunk) => {
      if (TooLarge) return
      size += chunk.length
      if (size > MAX_BODY) { TooLarge = true; parts.length = 0; reply(413); return }
      parts.push(chunk)
    })
    req.on('end', () => {
      if (TooLarge || res.headersSent) return
      const payload = Buffer.concat(parts, size)
      if (sandboxSecret !== undefined && !isVerifiedSandboxEvent(payload, signature, sandboxSecret, now)) {
        return reply(400)
      }
      const forward = http.request({
        host: upstreamHost, port: upstreamPort, path: PATH, method: 'POST',
        headers: { 'content-type': 'application/json', 'stripe-signature': signature, 'content-length': payload.length },
        timeout: 4000,
      }, (response) => {
        response.resume()
        response.on('end', () => {
          if (!res.headersSent) reply(response.statusCode >= 200 && response.statusCode < 300 ? 200 : 502)
        })
        response.on('error', () => { if (!res.headersSent) reply(502) })
      })
      forward.on('timeout', () => forward.destroy())
      forward.on('error', () => { if (!res.headersSent) reply(502) })
      forward.end(payload)
    })
  }
}
if (require.main === module) {
  const args = process.argv.slice(2)
  let sandboxSecret
  if (args.length) {
    try {
      if (args.length !== 1 || args[0] !== '--verify-sandbox-signature') throw new Error()
      sandboxSecret = readSandboxSigningSecret()
    } catch {
      process.stderr.write('Sandbox webhook signing file or mode is not valid\n')
      process.exit(1)
    }
  }
  const server = http.createServer({ headersTimeout: 8000, requestTimeout: 12000, maxHeaderSize: 8192 }, handler({ sandboxSecret }))
  server.listen(8091, '0.0.0.0')
}
module.exports = { HOST, PATH, handler }
