import { previewSearch } from "@/lib/commerce-preview/browse-ingress"

export const dynamic = "force-dynamic"

export function POST(request: Request) {
  return previewSearch(request, process.env)
}
