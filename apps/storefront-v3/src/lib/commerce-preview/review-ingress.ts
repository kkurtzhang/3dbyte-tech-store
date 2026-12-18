import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { NextRequest } from "next/server"
import { allowsCommerceRequest, compileActions } from "./review-action-policy.mjs"

type Env = Readonly<Record<string, string | undefined>>
let reviewedActions: ReturnType<typeof compileActions> | undefined

export function isCommerceReviewIngress(env: Env) {
  return env.APP_ENV === "commerce-preview" && env.NODE_ENV === "production" &&
    env.COMMERCE_PREVIEW_REVIEW_INGRESS === "true" &&
    env.COMMERCE_PREVIEW_BROWSE_INGRESS !== "true"
}

const PREVIEW_ORIGIN = "https://commerce-preview.3dbytetech.com.au"

export function isCommerceStripeSandboxReady(env: Env, buildPublicKey: string | undefined) {
  return isCommerceReviewIngress(env) &&
    env.COMMERCE_PREVIEW_STRIPE_SANDBOX === "true" &&
    env.NEXT_PUBLIC_SITE_URL === PREVIEW_ORIGIN &&
    env.MEDUSA_SERVER_BACKEND_URL === "http://medusa:9000" &&
    !env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET &&
    /^pk_test_[A-Za-z0-9_]{16,256}$/.test(buildPublicKey ?? "") &&
    env.NEXT_PUBLIC_STRIPE_KEY === buildPublicKey
}

// Do not expose payment UI on any private preview unless the same guard as
// the request ingress is ready. Non-preview checkout keeps its normal behavior.
export function isCheckoutPaymentEnabled(env: Env, buildPublicKey: string | undefined) {
  return env.APP_ENV !== "commerce-preview" || isCommerceStripeSandboxReady(env, buildPublicKey)
}

// The exact production build's manifest is always local to the app container.
// Read once, and retain only the vetted action IDs/scopes, not the source manifest.
function loadReviewActions() {
  return reviewedActions ??= compileActions(JSON.parse(readFileSync(
    join(process.cwd(), ".next", "server", "server-reference-manifest.json"), "utf8",
  )))
}

export function reviewRequestAllowed(request: NextRequest) {
  try {
    // Compare the static Next build key with the actual process environment.
    const env = process.env
    const sandboxReady = isCommerceStripeSandboxReady(env, process.env.NEXT_PUBLIC_STRIPE_KEY)
    if (request.nextUrl.pathname === "/api/health" &&
        env.COMMERCE_PREVIEW_STRIPE_SANDBOX === "true" && !sandboxReady) return false
    return allowsCommerceRequest({
      path: request.nextUrl.pathname,
      method: request.method,
      action: request.headers.get("next-action"),
      origin: request.headers.get("origin"),
      fetchSite: request.headers.get("sec-fetch-site"),
      image: request.nextUrl.searchParams.get("url"),
      actionMap: loadReviewActions(),
      sandboxReady,
    })
  } catch {
    // Don't expose manifest names, contents, or path from a misbuilt image.
    return false
  }
}
