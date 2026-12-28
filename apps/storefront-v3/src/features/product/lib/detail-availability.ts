import { cache } from "react"
import { unstable_rethrow } from "next/navigation"
import { getProductReadByHandle, type ProductReadResult } from "@/lib/medusa/products"
import { ReadTimeout, withinReadDeadline } from "@/lib/medusa/read-deadline"
import { getPricingContext } from "@/lib/medusa/regions.server"
import { loadProductPageData } from "./load-product-page-data"

// Share only the public summary within this request, never a shopper's prices.
export const getDetailSummary = cache(async (handle: string): Promise<ProductReadResult> => {
  try {
    return await withinReadDeadline(getProductReadByHandle(handle), 5000)
  } catch (error) {
    if (!(error instanceof ReadTimeout)) throw error
    return { status: "unavailable" }
  }
})

export async function getDetailPricing() {
  try {
    return await withinReadDeadline(getPricingContext(), 4000)
  } catch (error) {
    unstable_rethrow(error)
    console.warn("Product pricing is temporarily unavailable")
    return null
  }
}

export async function readDetail(handle: string, pricing: Awaited<ReturnType<typeof getPricingContext>>) {
  try {
    return await withinReadDeadline(loadProductPageData(handle, pricing), 8000)
  } catch (error) {
    if (!(error instanceof ReadTimeout)) throw error
    return { status: "unavailable" as const }
  }
}
