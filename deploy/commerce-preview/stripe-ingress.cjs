'use strict'
const http = require('node:http')
const HOST = 'commerce-preview-hooks.3dbytetech.com.au'
const PATH = '/hooks/payment/stripe_stripe'
const MAX_BODY = 1024 * 1024

function handler({ upstreamHost = 'medusa', upstreamPort = 9000 } = {}) {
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
  const server = http.createServer({ headersTimeout: 8000, requestTimeout: 12000, maxHeaderSize: 8192 }, handler())
  server.listen(8091, '0.0.0.0')
}
module.exports = { HOST, PATH, handler }
