import { NextResponse, type NextRequest } from "next/server"
import { isPreviewBrowseIngress, previewBrowseRequestAllowed } from "@/lib/commerce-preview/browse-ingress"
import { isCommerceReviewIngress, reviewRequestAllowed } from "@/lib/commerce-preview/review-ingress"

function denied() {
  return new NextResponse(null, {
    status: 404,
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" },
  })
}

export function proxy(request: NextRequest) {
  const env = process.env
  const browse = isPreviewBrowseIngress(env)
  const review = isCommerceReviewIngress(env)
  const reviewSelected = env.APP_ENV === "commerce-preview" &&
    env.COMMERCE_PREVIEW_REVIEW_INGRESS === "true"

  if (reviewSelected && !review) return denied()
  if (!browse && !review) return NextResponse.next()

  const allowed = review ? reviewRequestAllowed(request) : previewBrowseRequestAllowed(
    request.nextUrl.pathname, request.method, request.nextUrl.searchParams.get("url"),
  )
  if (!allowed) return denied()
  const response = NextResponse.next()
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
  if (review) response.headers.set("Cache-Control", "private, no-store")
  return response
}

export const config = { matcher: "/:path*" }
