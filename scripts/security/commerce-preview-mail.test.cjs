const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const net = require('node:net')
const cmsRequire = createRequire(resolve(__dirname, '../../apps/cms/package.json'))
const cmsPlugins = cmsRequire('./config/plugins.ts').default

const asEnv = (env) => Object.assign(
  (key, fallback) => env[key] ?? fallback,
  { bool: (key, fallback) => env[key] === undefined ? fallback : env[key] === 'true' },
)

test('commerce preview CMS email is a non-network transport with no copied credentials', async () => {
  const read = asEnv({ APP_ENV: 'commerce-preview', NODE_ENV: 'production', REQUIRE_MAIL_CONFIGURATION: 'true' })
  const absent = cmsPlugins({ env: read }).email.config
  const configured = cmsPlugins({ env: asEnv({
    APP_ENV: 'commerce-preview', NODE_ENV: 'production', REQUIRE_MAIL_CONFIGURATION: 'true',
    STRAPI_RESEND_API_KEY: 'synthetic-only-do-not-copy',
  }) }).email.config
  assert.deepEqual(configured, absent)
  assert.deepEqual(configured.providerOptions, { jsonTransport: true })
  assert.match(configured.settings.defaultFrom, /example\.invalid/)
  const transport = cmsRequire('@strapi/provider-email-nodemailer').init(configured.providerOptions, configured.settings)
  const connect = net.Socket.prototype.connect
  let connects = 0
  net.Socket.prototype.connect = () => { connects++; throw new Error('Socket disabled in this synthetic test') }
  try {
    const result = await transport.send({
      to: 'preview@example.invalid', subject: 'Synthetic account test', text: 'Synthetic email content',
    })
    assert.equal(JSON.parse(result.message).text, 'Synthetic email content')
    assert.equal(connects, 0)
  } finally {
    net.Socket.prototype.connect = connect
    transport.close()
  }
})

test('staging and production Compose startup retain their original SMTP requirements and profiles', () => {
  for (const [mode, from] of [['staging', 'staging-cms@3dbytetech.com.au'], ['production', 'cms@3dbytetech.com.au']]) {
    const flag = { APP_ENV: mode, REQUIRE_MAIL_CONFIGURATION: 'true' }
    assert.throws(() => cmsPlugins({ env: asEnv(flag) }), /STRAPI_RESEND_API_KEY is required/)
    const { providerOptions, settings } = cmsPlugins({ env: asEnv({ ...flag, STRAPI_RESEND_API_KEY: 'synthetic-only' }) }).email.config
    assert.equal(providerOptions.host, 'smtp.resend.com')
    assert.equal(providerOptions.port, 465)
    assert.equal(settings.testAddress, from)
  }
})

test('Compose passes the explicit app mode and enables runtime credential validation without requiring preview mail keys at interpolation', () => {
  const compose = readFileSync(resolve(__dirname, '../../docker-compose.yml'), 'utf8')
  assert.equal((compose.match(/APP_ENV: "\$\{APP_ENV:-production\}"/g) ?? []).length, 2)
  assert.equal((compose.match(/REQUIRE_MAIL_CONFIGURATION: "true"/g) ?? []).length, 2)
  for (const name of ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'STRAPI_RESEND_API_KEY']) {
    assert.ok(compose.includes(name + ': "${' + name + ':-}"'))
    assert.ok(!compose.includes(name + ': "${' + name + ':?'))
  }
})
