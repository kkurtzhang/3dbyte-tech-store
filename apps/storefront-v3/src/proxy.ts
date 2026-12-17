import { NextResponse, type NextRequest } from "next/server"
import { isPreviewBrowseIngress, previewBrowseRequestAllowed } from "@/lib/commerce-preview/browse-ingress"

export function proxy(request: NextRequest) {
  if (!isPreviewBrowseIngress(process.env)) return NextResponse.next()
  if (!previewBrowseRequestAllowed(
    request.nextUrl.pathname, request.method, request.nextUrl.searchParams.get("url"),
  )) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } })
  }
  const response = NextResponse.next()
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
  return response
}

export const config = { matcher: "/:path*" }
