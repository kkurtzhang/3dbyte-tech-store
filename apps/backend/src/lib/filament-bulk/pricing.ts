export const FILAMENT_TIERS = [5, 10] as const
export const FILAMENT_CODES = { 5: "FILAMENT-MIX-5", 10: "FILAMENT-MIX-10" } as const

export type FilamentBulkConfig = { productIds: string[]; variantProducts: Map<string, string> }

type PricingLine = {
  quantity?: number | null
  product_id?: string | null
  variant_id?: string | null
  is_discountable?: boolean | null
  metadata?: Record<string, unknown> | null
}

export function readFilamentBulkConfig(
  value = process.env.FILAMENT_BULK_CATALOG,
): FilamentBulkConfig | null {
  if (!value || value.length > 24_000) return null
  try {
    const products: unknown = JSON.parse(value)
    if (!products || typeof products !== "object" || Array.isArray(products)) return null
    const entries = Object.entries(products)
    if (entries.length < 1 || entries.length > 100) return null

    const variantProducts = new Map<string, string>()
    for (const [product, variants] of entries) {
      if (!/^prod_[\w-]+$/.test(product) || !Array.isArray(variants) || !variants.length) return null
      for (const variant of variants) {
        if (typeof variant !== "string" || !/^variant_[\w-]+$/.test(variant) || variantProducts.has(variant)) return null
        variantProducts.set(variant, product)
      }
    }
    return { productIds: entries.map(([product]) => product), variantProducts }
  } catch {
    return null
  }
}

export function buildFilamentPromotionContext<T extends PricingLine>(
  cart: { currency_code?: string | null; items?: T[] | null },
  config: FilamentBulkConfig | null,
) {
  let count = 0
  const items = (cart.items ?? []).map(item => {
    const quantity = item.quantity ?? 0
    const metadata = item.metadata
    const eligible = Boolean(config && cart.currency_code === "aud" && item.variant_id &&
      item.product_id && config.variantProducts.get(item.variant_id) === item.product_id &&
      item.is_discountable === true && !metadata?.bundle_key && !metadata?.bundle_id &&
      metadata?.preorder_status !== "enabled" && !metadata?.preorder_available_date &&
      Number.isSafeInteger(quantity) && quantity > 0)
    if (eligible) count += quantity
    return { ...item, filament_bulk_eligible: eligible ? "yes" : "no" }
  })
  return { items, filament_bulk_tier: count >= 10 ? "10" : count >= 5 ? "5" : "none" }
}
