import type { MedusaCart } from "@/lib/medusa/types"

export function countEligibleCartRolls(cart: MedusaCart | null, variantIds: readonly string[]): number {
  if (!cart || cart.region?.currency_code !== "aud") return 0

  const allowed = new Set(variantIds)
  return (cart.items ?? []).reduce((total, item) => {
    const metadata = item.metadata
    if (!item.variant_id || !allowed.has(item.variant_id) || item.is_discountable !== true ||
        metadata?.bundle_id || metadata?.bundle_key || metadata?.preorder_available_date ||
        metadata?.preorder_status === "enabled") return total
    return total + item.quantity
  }, 0)
}
