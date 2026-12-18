"use client"

import { useId, useRef, useState } from "react"
import Link from "next/link"
import { Layers3 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { loadCartFilamentCatalogue } from "@/app/actions/filament-catalogue"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"
import type { MedusaCart } from "@/lib/medusa/types"
import { countEligibleCartRolls } from "../lib/eligible-cart-rolls"
import { FILAMENT_OFFER_PATH } from "../lib/mix-catalogue"
import { FilamentMixPicker } from "./filament-mix-picker"

type Catalogue = NonNullable<Awaited<ReturnType<typeof loadCartFilamentCatalogue>>>

export function FilamentCartProgress({ cart, offer }: { cart: MedusaCart; offer: FilamentBulkOffer }) {
  const panelId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const loading = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [loadState, setLoadState] = useState<"idle" | "loading" | "unavailable">("idle")
  const [added, setAdded] = useState(false)
  if (cart.region?.currency_code !== "aud") return null

  const tiers = [...offer.tiers].sort((a, b) => a.minimum - b.minimum)
  const count = countEligibleCartRolls(cart, offer.variant_ids)
  const applied = tiers.findLast(tier => tier.minimum <= count &&
    cart.promotions?.some(promo => promo.code === `FILAMENT-MIX-${tier.minimum}`))
  const next = tiers.find(tier => tier.minimum > count)
  const remaining = next ? next.minimum - count : 0

  async function openPicker() {
    setExpanded(!expanded)
    setAdded(false)
    if (expanded || loading.current) return

    loading.current = true
    setLoadState("loading")
    setCatalogue(null)
    try {
      const result = await loadCartFilamentCatalogue()
      if (result?.groups.some(group => group.options.some(option => option.max > 0))) {
        setCatalogue(result)
        setLoadState("idle")
      } else {
        setLoadState("unavailable")
      }
    } catch {
      setLoadState("unavailable")
    } finally {
      loading.current = false
    }
  }

  return (
    <aside aria-label="Filament bulk pricing" className="mb-4 space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
      <div className="flex items-center gap-2">
        <Layers3 className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="font-bold">Mix &amp; Match Filament</p>
        <span className="ml-auto text-xs font-medium">{count} eligible {count === 1 ? "roll" : "rolls"}</span>
      </div>
      {tiers.length > 0 && (
        <ol aria-label="Bulk discount milestones" className="flex flex-wrap gap-2">
          {tiers.map(tier => (
            <li key={tier.minimum} aria-current={tier === applied ? "step" : undefined}
              className={tier === applied ? "rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground" : "rounded-full border bg-background px-2.5 py-1 text-xs font-semibold"}>
              {tier.minimum}+ rolls: {tier.discount_percent}% off
            </li>
          ))}
        </ol>
      )}
      <div aria-live="polite">
        {added && <p>Rolls added to your cart.</p>}
        {applied && <p className="font-semibold">{next ? `${applied.minimum}-roll discount applied.` : "Best tier applied."} {applied.discount_percent}% off eligible rolls.</p>}
        {next && <p>Add {remaining} more eligible {remaining === 1 ? "roll" : "rolls"} to unlock {next.discount_percent}% off.</p>}
      </div>
      <Button ref={button} type="button" variant="outline" size="sm" aria-expanded={expanded} aria-controls={panelId} onClick={() => void openPicker()}>
        {expanded ? "Hide eligible rolls" : "Add eligible rolls"}
      </Button>
      <div id={panelId} hidden={!expanded}>
        {expanded && loadState === "loading" && <p role="status">Loading eligible rolls…</p>}
        {expanded && loadState === "unavailable" && (
          <p role="status">No eligible rolls are available in this picker right now. <Link href={FILAMENT_OFFER_PATH} className="underline">Browse filament</Link></p>
        )}
        {expanded && catalogue && (
          <FilamentMixPicker groups={catalogue.groups} offer={catalogue.offer} showTiers={false} onAdded={() => {
            setExpanded(false)
            setAdded(true)
            button.current?.focus()
          }} />
        )}
      </div>
    </aside>
  )
}
