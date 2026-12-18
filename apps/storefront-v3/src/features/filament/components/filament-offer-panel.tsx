import { FilamentMixPicker } from "./filament-mix-picker"
import type { FilamentMixCatalogue } from "../lib/mix-catalogue"

type FilamentOfferPanelProps = {
  catalogue: FilamentMixCatalogue
  context: "category" | "product"
  selectedVariantId?: string
  featuredProductId?: string
}

export function FilamentOfferPanel({ catalogue, context, selectedVariantId, featuredProductId }: FilamentOfferPanelProps) {
  const { offer, groups } = catalogue
  const category = context === "category"
  const chosenVariant = selectedVariantId
    ? groups.flatMap(group => group.options).find(option => option.id === selectedVariantId)
    : undefined
  const featured = groups.find(group => group.id === featuredProductId)
  const pickerGroups = featured ? [featured, ...groups.filter(group => group !== featured)] : groups
  const available = groups.some(group => group.options.some(option => option.max > 0))
  const hasChosenOffer = Boolean(chosenVariant && chosenVariant.max > 0)

  if (!available) return null

  return (
    <section
      id={category ? "mix-and-match" : undefined}
      aria-label="Mix & Match filament"
      className={category
        ? "scroll-mt-24 space-y-4 rounded-xl border border-primary/40 bg-gradient-to-br from-primary/15 via-primary/5 to-card px-5 py-6 sm:p-7"
        : "space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4"}
    >
      <div className="space-y-2">
        {category ? (
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Mix &amp; Match Filament</h2>
        ) : (
          <p className="font-semibold">Mix &amp; Match Filament</p>
        )}
        <p className="text-sm">
          {category
            ? "Mix eligible colours and materials. Savings apply automatically in your cart."
            : hasChosenOffer
              ? "This option counts. Mix it with other eligible rolls to save automatically."
              : chosenVariant
                ? "This option is sold out. Mix other eligible colours and materials to save."
                : selectedVariantId
                  ? "This option doesn’t count. Choose eligible colours and materials to save."
                  : "Choose an eligible option or mix colours below. Savings apply automatically."}
        </p>
      </div>
      <ul aria-label="Bulk discount tiers" className="flex flex-wrap gap-2">
        {offer.tiers.map(tier => (
          <li key={tier.minimum} className="rounded-md border border-primary/25 bg-background px-3 py-2 text-sm font-medium">
            {tier.minimum}+ rolls <strong className="ml-1">{tier.discount_percent}% off</strong>
          </li>
        ))}
      </ul>
      <details className="rounded-md border border-primary/20 bg-background/80">
        <summary className="cursor-pointer rounded-md px-3 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          {category ? "Choose eligible rolls" : "Choose more colours"}
        </summary>
        <div className="border-t border-primary/20 p-3">
          <FilamentMixPicker groups={pickerGroups} offer={offer} showTiers={false} />
        </div>
      </details>
    </section>
  )
}
