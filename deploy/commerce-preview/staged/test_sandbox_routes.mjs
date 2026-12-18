import assert from "node:assert/strict"
import test from "node:test"

import { getMedusaStripeOptions } from "../../../apps/backend/src/lib/medusa-runtime-config.ts"
import { isCheckoutPaymentEnabled, isCommerceStripeSandboxReady } from "../../../apps/storefront-v3/src/lib/commerce-preview/review-ingress.ts"
import { allowsCommerceRequest } from "../../../apps/storefront-v3/src/lib/commerce-preview/review-action-policy.mjs"

const origin = "https://commerce-preview.3dbytetech.com.au"
const flag = "COMMERCE_PREVIEW_STRIPE_SANDBOX"
const key = "pk_test_" + "x".repeat(30)
const server = "rk_test_" + "y".repeat(30)
const hook = "whsec_" + "z".repeat(30)
const common = { APP_ENV: "commerce-preview", NODE_ENV: "production", [flag]: "true" }
const browser = { ...common, NEXT_PUBLIC_SITE_URL: origin,
  MEDUSA_SERVER_BACKEND_URL: "http://medusa:9000",
  COMMERCE_PREVIEW_REVIEW_INGRESS: "true", COMMERCE_PREVIEW_BROWSE_INGRESS: "false",
  NEXT_PUBLIC_STRIPE_KEY: key }
const medusa = { ...common, COMMERCE_PREVIEW_HEALTH_ONLY: "false",
  STOREFRONT_URL: origin, STORE_CORS: origin, ORDER_EMAILS_ENABLED: "false",
  NEXT_PUBLIC_STRIPE_KEY: key, STRIPE_SECRET_KEY: server, STRIPE_WEBHOOK_SECRET: hook }

test("the preview sandbox needs opt-in, review scope and matching build/runtime test keys", () => {
  assert.equal(isCommerceStripeSandboxReady(browser, key), true)
  for (const changes of [
    { [flag]: undefined }, { [flag]: "false" }, { [flag]: "1" },
    { APP_ENV: "staging" }, { APP_ENV: "production" }, { NODE_ENV: "development" },
    { COMMERCE_PREVIEW_REVIEW_INGRESS: undefined }, { COMMERCE_PREVIEW_BROWSE_INGRESS: "true" },
    { MEDUSA_SERVER_BACKEND_URL: "https://different.invalid" },
    { NEXT_PUBLIC_SITE_URL: "https://different.invalid" },
    { NEXT_PUBLIC_STRIPE_KEY: undefined }, { NEXT_PUBLIC_STRIPE_KEY: "pk_live_" + "x".repeat(30) },
    { STRIPE_SECRET_KEY: server }, { STRIPE_WEBHOOK_SECRET: hook },
  ]) assert.equal(isCommerceStripeSandboxReady({ ...browser, ...changes }, key), false)
  for (const badBuild of [undefined, "", "pk_test_short", "pk_live_" + "x".repeat(30), "pk_test_" + "m".repeat(30)]) {
    assert.equal(isCommerceStripeSandboxReady(browser, badBuild), false)
  }
})

test("only an explicitly ready Sandbox enables payments on a private preview page", () => {
  assert.equal(isCheckoutPaymentEnabled(browser, key), true)
  assert.equal(isCheckoutPaymentEnabled(browser, undefined), false)
  assert.equal(isCheckoutPaymentEnabled(browser, "pk_live_" + "x".repeat(30)), false)
  assert.equal(isCheckoutPaymentEnabled(browser, key + "mismatch"), false)
  for (const changes of [
    { [flag]: "false" },
    { COMMERCE_PREVIEW_REVIEW_INGRESS: "false" },
    { COMMERCE_PREVIEW_BROWSE_INGRESS: "true" },
    { STRIPE_SECRET_KEY: server },
    { NEXT_PUBLIC_STRIPE_KEY: undefined },
  ]) assert.equal(isCheckoutPaymentEnabled({ ...browser, ...changes }, key), false)
  for (const APP_ENV of ["staging", "production", "development", undefined]) {
    assert.equal(isCheckoutPaymentEnabled({ APP_ENV }, undefined), true)
  }
})

test("preview stays provider-off without opt-in and existing non-preview config stays unchanged", () => {
  assert.equal(getMedusaStripeOptions({ ...medusa, [flag]: undefined }), undefined)
  assert.equal(getMedusaStripeOptions({ APP_ENV: "commerce-preview", NODE_ENV: "production",
    COMMERCE_PREVIEW_HEALTH_ONLY: "true" }), undefined)
  assert.deepEqual(getMedusaStripeOptions({ APP_ENV: "production", NODE_ENV: "production",
    STRIPE_SECRET_KEY: "fixture-existing-key", STRIPE_WEBHOOK_SECRET: hook }), {
    apiKey: "fixture-existing-key", webhookSecret: hook,
  })
})

test("Medusa accepts only complete credentials and rejects live, wrong-environment or partial settings", () => {
  assert.deepEqual(getMedusaStripeOptions(medusa), { apiKey: server, webhookSecret: hook })
  assert.deepEqual(getMedusaStripeOptions({ ...medusa, STRIPE_SECRET_KEY: server.replace("rk_", "sk_") }),
    { apiKey: server.replace("rk_", "sk_"), webhookSecret: hook })
  for (const changes of [
    { APP_ENV: "production" }, { NODE_ENV: "development" },
    { COMMERCE_PREVIEW_HEALTH_ONLY: "true" }, { COMMERCE_PREVIEW_HEALTH_ONLY: undefined },
    { STORE_CORS: "https://different.invalid" }, { STOREFRONT_URL: "https://different.invalid" },
    { ORDER_EMAILS_ENABLED: "true" }, { ORDER_EMAILS_ENABLED: undefined },
    { STRIPE_SECRET_KEY: undefined }, { STRIPE_SECRET_KEY: "rk_live_" + "x".repeat(30) },
    { STRIPE_WEBHOOK_SECRET: undefined }, { STRIPE_WEBHOOK_SECRET: "whsec_not_a_token!" },
    { NEXT_PUBLIC_STRIPE_KEY: undefined }, { NEXT_PUBLIC_STRIPE_KEY: "pk_live_" + "x".repeat(30) },
  ]) assert.throws(() => getMedusaStripeOptions({ ...medusa, ...changes }),
    /Stripe sandbox requires|Health-only bootstrap cannot/)
})

test("sandbox admission changes only the exact four reviewed actions and the return GET", () => {
  const ids = ["0", "1", "2", "3", "4"].map(x => x.repeat(42))
  const actionMap = new Map([[ids[0], "payment"], [ids[1], "payment"],
    [ids[2], "paymentReturn"], [ids[3], "paymentReturn"], [ids[4], "shell"]])
  const check = (sandboxReady, path, method, others = {}) => allowsCommerceRequest({
    sandboxReady, path, method, origin, actionMap, ...others,
  })
  for (const enabled of [false, true]) {
    assert.equal(check(enabled, "/checkout/confirmation", "GET"), enabled)
    assert.equal(check(enabled, "/checkout/confirmation", "HEAD"), false)
    assert.equal(check(enabled, "/checkout/confirmation", "POST"), false)
    for (const [i, action] of ids.slice(0, 4).entries()) {
      const path = i < 2 ? "/checkout" : "/checkout/status"
      const wrongPage = i < 2 ? "/checkout/status" : "/checkout"
      assert.equal(check(enabled, path, "POST", { action, fetchSite: "same-origin" }), enabled)
      assert.equal(check(enabled, wrongPage, "POST", { action }), false)
      assert.equal(check(enabled, path, "POST", { action, origin: "https://different.invalid" }), false)
      assert.equal(check(enabled, path, "POST", { action, fetchSite: "cross-site" }), false)
    }
    assert.equal(check(enabled, "/cart", "POST", { action: ids[4] }), true)
    for (const path of ["/hooks/payment/stripe_stripe", "/app", "/admin", "/store/carts", "/auth/google/callback"]) {
      assert.equal(check(enabled, path, "GET"), false)
      assert.equal(check(enabled, path, "POST", { action: ids[0] }), false)
    }
  }
})
