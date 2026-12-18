import type { FilamentMixCatalogue } from "@/features/filament/lib/mix-catalogue"
import { sdk } from "./client"
import type { PricingContext } from "./regions"
import type { MedusaProductWithPreorder } from "./types"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"

const namedSwatches = new Map([
  ["red", "#d62940"],
  ["white", "#f2f1ee"],
  ["black", "#171719"],
  ["blue", "#2358bd"],
  ["green", "#278250"],
  ["grey", "#76767d"],
  ["gray", "#76767d"],
  ["yellow", "#ebca2b"],
  ["orange", "#ef7d36"],
  ["pink", "#e67faa"],
  ["purple", "#7745b6"],
])

export async function getFilamentBulkOffer(): Promise<FilamentBulkOffer | null> {
  try {
    const { offer } = await sdk.client.fetch<{ offer: FilamentBulkOffer | null }>("/store/filament-bulk", {
      cache: "no-store",
    })
    return offer
  } catch {
    return null
  }
}

/** Load real AU variant stock and price without making the offer a required catalogue dependency. */
export async function getFilamentMixCatalogue(
  pricing: PricingContext,
  knownOffer?: FilamentBulkOffer | null,
): Promise<FilamentMixCatalogue | null> {
  if (pricing.currency_code !== "aud" || pricing.country_code !== "au") return null

  const offer = knownOffer === undefined ? await getFilamentBulkOffer() : knownOffer
  if (!offer?.product_ids.length || !offer.variant_ids.length) return null

  try {
    const { products } = await sdk.client.fetch<{ products: MedusaProductWithPreorder[] }>("/store/products", {
      cache: "no-store",
      query: {
        id: offer.product_ids,
        limit: 100,
        region_id: pricing.region_id,
        country_code: pricing.country_code,
        fields: "id,title,discountable,*variants,*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,*variants.preorder_variant",
      },
    })
    const allowed = new Set(offer.variant_ids)
    const productIds = new Set(offer.product_ids)
    const groups = products.flatMap(product => {
      if (!productIds.has(product.id) || product.discountable === false) return []
      const options = (product.variants ?? []).flatMap(variant => {
        const preorder = variant.preorder_variant
        const price = variant.calculated_price
        const amount = price?.calculated_amount
        if (!allowed.has(variant.id) || typeof amount !== "number" ||
            !Number.isFinite(amount) || amount < 0 || price?.currency_code?.toLowerCase() !== "aud" ||
            preorder?.status === "enabled") return []
        const meta = variant.metadata
        const hex = meta?.colour_hex ?? meta?.color_hex
        const colourHex = typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex)
          ? hex
          : namedSwatches.get(variant.title?.trim().toLowerCase() ?? "")
        return [{
          id: variant.id,
          title: variant.title || "Standard",
          regularPrice: amount,
          max: variant.manage_inventory === false ? 100 : Math.max(0, Math.min(100, Math.trunc(variant.inventory_quantity ?? 0))),
          managedInventory: variant.manage_inventory !== false,
          ...(colourHex ? { colourHex } : {}),
        }]
      })
      return options.length ? [{ id: product.id, title: product.title, options }] : []
    })
    return groups.length ? { offer, groups } : null
  } catch {
    return null
  }
}
