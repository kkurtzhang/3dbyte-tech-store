import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import cmsPlugins from '../../apps/cms/config/plugins.ts'

// Compose expands its variables before the app knows its mode. Require the
// runtime guard in the CMS service, then exercise the actual CMS configuration.
const compose = readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8')
const cms = compose.match(/^  cms:\n((?:(?!^  [\w-]+:)[\s\S])*)/m)?.[1]
assert.ok(cms, 'Compose must define the CMS service')
for (const binding of [
  'APP_ENV: "${APP_ENV:-production}"',
  'REQUIRE_MAIL_CONFIGURATION: "true"',
  'STRAPI_RESEND_API_KEY: "${STRAPI_RESEND_API_KEY:-}"',
]) {
  assert.ok(cms.split('\n').some(line => line.trim() === binding), `CMS Compose must bind ${binding}`)
}

function configure(mode, key) {
  const values = { APP_ENV: mode, NODE_ENV: 'production', STRAPI_RESEND_API_KEY: key }
  const env = Object.assign(
    (name, fallback) => values[name] ?? fallback,
    { bool: (name, fallback) => name === 'REQUIRE_MAIL_CONFIGURATION' ? true : fallback },
  )
  return cmsPlugins({ env }).email.config
}

const syntheticKey = 'policy-check-local-only'
for (const mode of [undefined, 'staging', 'production']) {
  for (const key of [undefined, '', '   ']) {
    assert.throws(() => configure(mode, key), /STRAPI_RESEND_API_KEY is required/)
  }
  const { providerOptions } = configure(mode, syntheticKey)
  assert.equal(providerOptions.host, 'smtp.resend.com')
  assert.equal(providerOptions.secure, true)
  assert.equal(providerOptions.auth.pass, syntheticKey)
}

const preview = configure('commerce-preview')
assert.deepEqual(preview.providerOptions, { jsonTransport: true })
assert.deepEqual(configure('commerce-preview', syntheticKey), preview)
console.log('CMS mail policy: protected deployments require credentials; private preview cannot send SMTP.')
