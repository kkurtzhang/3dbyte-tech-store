import { previewProducts } from "@/lib/commerce-preview/browse-ingress"

export const dynamic = "force-dynamic"

export function GET(request: Request) {
  return previewProducts(request, process.env)
}
