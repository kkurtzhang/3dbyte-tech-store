import Link from "next/link"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"
import type { MedusaCart } from "@/lib/medusa/types"

export function FilamentCartProgress({ cart, offer }: { cart: MedusaCart; offer: FilamentBulkOffer }) {
  if (cart.region?.currency_code !== "aud") return null

  const allowed = new Set(offer.variant_ids)
  const count = (cart.items ?? []).reduce((total, item) => {
    const metadata = item.metadata
    if (!item.variant_id || !allowed.has(item.variant_id) || item.is_discountable !== true ||
        metadata?.bundle_id || metadata?.bundle_key || metadata?.preorder_available_date ||
        metadata?.preorder_status === "enabled") return total
    return total + item.quantity
  }, 0)
  const applied = offer.tiers.find(tier =>
    cart.promotions?.some(promo => promo.code === `FILAMENT-MIX-${tier.minimum}`))
  const next = offer.tiers.find(tier => tier.minimum > count)
  const remaining = next ? next.minimum - count : 0

  return (
    <aside aria-label="Filament bulk pricing" className="mb-4 space-y-1 rounded-lg border bg-muted/30 p-4 text-sm">
      <p className="font-semibold">Mix &amp; Match Filament</p>
      {applied && <p>{applied.discount_percent}% off eligible rolls applied.</p>}
      {next && <p>Add {remaining} more eligible {remaining === 1 ? "roll" : "rolls"} to unlock {next.discount_percent}% off.</p>}
      <Link href="/filament-mix" className="inline-block underline">Shop eligible filament</Link>
    </aside>
  )
}
