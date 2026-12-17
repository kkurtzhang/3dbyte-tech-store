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

// The exact production build's manifest is always local to the app container.
// Read once, and retain only the vetted action IDs/scopes, not the source manifest.
function loadReviewActions() {
  return reviewedActions ??= compileActions(JSON.parse(readFileSync(
    join(process.cwd(), ".next", "server", "server-reference-manifest.json"), "utf8",
  )))
}

export function reviewRequestAllowed(request: NextRequest) {
  try {
    return allowsCommerceRequest({
      path: request.nextUrl.pathname,
      method: request.method,
      action: request.headers.get("next-action"),
      origin: request.headers.get("origin"),
      fetchSite: request.headers.get("sec-fetch-site"),
      image: request.nextUrl.searchParams.get("url"),
      actionMap: loadReviewActions(),
      // This cart-only overlay does not configure or activate payments.
      sandboxReady: false,
    })
  } catch {
    // Don't expose manifest names, contents, or path from a misbuilt image.
    return false
  }
}
