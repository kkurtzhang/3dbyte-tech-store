import type { Metadata } from "next"
import { notFound } from "next/navigation"
import Link from "next/link"
import { sdk } from "@/lib/medusa/client"
import { getFilamentBulkOffer } from "@/lib/medusa/filament-bulk"
import { getPricingContext } from "@/lib/medusa/regions.server"
import { FilamentMixPicker } from "@/features/filament/components/filament-mix-picker"

export const metadata: Metadata = {
  title: "Mix & Match Filament",
  alternates: { canonical: "/filament-mix" },
  description: "Choose your filament colours and unlock automatic bulk pricing.",
}

export default async function FilamentMixPage() {
  const offer = await getFilamentBulkOffer()
  if (!offer) notFound()

  const pricing = await getPricingContext()
  if (pricing.currency_code !== "aud") notFound()

  const { products } = await sdk.store.product.list({
    id: offer.product_ids,
    limit: 100,
    region_id: pricing.region_id,
    country_code: pricing.country_code,
    fields: "id,title,*variants,*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,*variants.preorder_variant",
  })
  const allowed = new Set(offer.variant_ids)
  const groups = products.map(product => ({
    id: product.id,
    title: product.title,
    options: (product.variants ?? []).flatMap(variant => {
      const preorder = (variant as { preorder_variant?: { status?: string } }).preorder_variant
      const amount = variant.calculated_price?.calculated_amount
      if (!allowed.has(variant.id) || typeof amount !== "number" || preorder?.status === "enabled") return []
      return [{
        id: variant.id,
        title: variant.title || "Standard",
        regularPrice: amount,
        max: variant.manage_inventory === false ? 100 : Math.max(0, Math.min(100, variant.inventory_quantity ?? 0)),
      }]
    }),
  })).filter(group => group.options.length)

  return (
    <main className="container max-w-5xl space-y-8 py-10 md:py-16">
      <header className="space-y-3">
        <p className="font-mono text-sm uppercase tracking-wider text-muted-foreground">Filament bulk buy</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Mix &amp; Match Filament</h1>
        <p className="max-w-xl text-muted-foreground">Choose any combination of eligible colours. The discount applies automatically to all eligible rolls in your cart, including rolls added from product pages.</p>
      </header>
      {groups.length ? <FilamentMixPicker groups={groups} tiers={offer.tiers} /> : (
        <p>There are no eligible rolls available right now. <Link href="/shop" className="underline">Browse the shop</Link></p>
      )}
    </main>
  )
}
