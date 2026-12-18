import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { getPreviewStripeEventBusOptions } from "../../../apps/backend/src/lib/medusa-runtime-config.ts"

const full = {
  APP_ENV: "commerce-preview",
  NODE_ENV: "production",
  COMMERCE_PREVIEW_STRIPE_SANDBOX: "true",
  COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS: "true",
  COMMERCE_PREVIEW_HEALTH_ONLY: "false",
  STORE_CORS: "https://commerce-preview.3dbytetech.com.au",
  STOREFRONT_URL: "https://commerce-preview.3dbytetech.com.au",
  ORDER_EMAILS_ENABLED: "false",
  MEDUSA_WORKER_MODE: "shared",
  REDIS_URL: "redis://redis:6379/0",
  NEXT_PUBLIC_STRIPE_KEY: "pk_test_" + "p".repeat(32),
  STRIPE_SECRET_KEY: "rk_test_" + "k".repeat(32),
  STRIPE_WEBHOOK_SECRET: "whsec_" + "w".repeat(32),
}

test("durable sandbox event processing is absent from ordinary preview and other default runtime", () => {
  assert.equal(getPreviewStripeEventBusOptions({APP_ENV:"commerce-preview"}), undefined)
  assert.equal(getPreviewStripeEventBusOptions({APP_ENV:"production"}), undefined)
})

test("worker requires private isolated Redis, test keys and shared mode", () => {
  assert.deepEqual(getPreviewStripeEventBusOptions(full), {
    redisUrl: "redis://redis:6379/0", queueName: "commerce-preview-stripe-events"
  })
  for (const patch of [
    { REDIS_URL: "redis://staging:6379/0" }, { MEDUSA_WORKER_MODE:"server" },
    { COMMERCE_PREVIEW_STRIPE_SANDBOX: "false" }, { APP_ENV:"staging" },
    { STRIPE_SECRET_KEY: "sk_live_" + "l".repeat(32) }, { ORDER_EMAILS_ENABLED: "true" },
  ]) assert.throws(() => getPreviewStripeEventBusOptions({...full, ...patch}))
})

test("durable private Redis delta does not silently evict events or broaden networking", () => {
  const value = JSON.parse(readFileSync(new URL("./stripe-sandbox-worker.json", import.meta.url), "utf8"))
  assert.deepEqual(Object.keys(value.services).sort(), ["medusa", "redis"])
  assert.deepEqual(value.services.medusa.environment, {
    MEDUSA_WORKER_MODE:"shared", COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS:"true",
  })
  assert.deepEqual(value.services.redis, {command:[
    "redis-server","--appendonly","yes","--appendfsync","always",
    "--maxmemory","192mb","--maxmemory-policy","noeviction",
  ]})
})
