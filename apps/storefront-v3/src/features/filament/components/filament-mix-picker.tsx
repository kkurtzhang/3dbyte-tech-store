"use client"

import { useId, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { useCart } from "@/context/cart-context"
import { formatCustomerPrice } from "@/lib/pricing/customer-pricing"
import { countEligibleCartRolls } from "../lib/eligible-cart-rolls"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"

import type { FilamentMixGroup, FilamentMixOption } from "../lib/mix-catalogue"

type Props = {
  groups: FilamentMixGroup[]
  offer: FilamentBulkOffer
  showTiers?: boolean
  onAdded?: () => void
}

export function FilamentMixPicker({ groups, offer, showTiers = true, onAdded }: Props) {
  const fieldPrefix = useId()
  const { cart, isLoading, addFilamentMix } = useCart()
  const { tiers } = offer
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [status, setStatus] = useState<"idle" | "adding" | "added" | "error" | "review">("idle")
  const submitting = useRef(false)
  const inCart = new Map<string, number>()
  for (const line of cart?.items ?? []) {
    const metadata = line.metadata
    if (metadata?.preorder_status === "enabled" || metadata?.preorder_available_date) continue
    if (line.variant_id) inCart.set(line.variant_id, (inCart.get(line.variant_id) ?? 0) + line.quantity)
  }
  const available = (option: FilamentMixOption) => option.managedInventory === false
    ? option.max
    : Math.max(0, option.max - (inCart.get(option.id) ?? 0))
  const selected = (option: FilamentMixOption) => Math.min(quantities[option.id] ?? 0, available(option))
  const items = groups.flatMap(group => group.options.flatMap(option => {
    const quantity = selected(option)
    return quantity > 0 ? [{ variant_id: option.id, quantity }] : []
  }))
  const count = items.reduce((sum, item) => sum + item.quantity, 0)

  const projectedCount = count + countEligibleCartRolls(cart, offer.variant_ids)
  const nextTier = tiers.find(tier => tier.minimum > projectedCount)
  const topTier = tiers.at(-1)
  const remaining = nextTier ? nextTier.minimum - projectedCount : 0

  function setQuantity(option: FilamentMixOption, value: number) {
    setQuantities(current => ({ ...current, [option.id]: Math.max(0, Math.min(Math.trunc(value || 0), available(option))) }))
    setStatus("idle")
  }

  async function add() {
    if (submitting.current || isLoading || items.length === 0 || items.length > 100) return
    submitting.current = true
    setStatus("adding")
    try {
      await addFilamentMix(items)
      setQuantities({})
      setStatus("added")
    } catch (error) {
      setStatus(error instanceof Error && error.message === "REVIEW_EXISTING_CART" ? "review" : "error")
      return
    } finally {
      submitting.current = false
    }
    onAdded?.()
  }

  return (
    <div className="space-y-6">
      {showTiers && <ul aria-label="Discount tiers" className="flex flex-wrap gap-3">
        {tiers.map(tier => (
          <li key={tier.minimum} className="rounded-lg border bg-muted/30 px-4 py-3">
            <strong>{tier.minimum}+ rolls</strong><span className="ml-2">{tier.discount_percent}% off</span>
          </li>
        ))}
      </ul>}
      {groups.map(group => (
        <fieldset key={group.id} className="space-y-3 rounded-lg border p-4">
          <legend className="px-2 text-lg font-semibold">{group.title}</legend>
          {group.options.map(option => {
            const max = available(option)
            const quantity = selected(option)
            const fieldId = `${fieldPrefix}-${option.id}`
            return (
              <div key={option.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0">
                <div>
                  <label htmlFor={fieldId} className="flex items-center gap-2 font-medium">
                    {option.colourHex && <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border border-border" style={{ backgroundColor: option.colourHex }} />}
                    {option.title}
                  </label>
                  <p className="text-sm text-muted-foreground">{formatCustomerPrice(option.regularPrice, "AUD")} each before bulk discount</p>
                </div>
                {max > 0 ? (
                  <div className="flex items-center gap-1">
                    <Button type="button" variant="outline" size="icon" aria-label={`Remove one ${group.title} ${option.title}`} disabled={status === "adding" || !quantity} onClick={() => setQuantity(option, quantity - 1)}>−</Button>
                    <input id={fieldId} aria-label={`${group.title} ${option.title} quantity`} type="number" inputMode="numeric" min={0} max={max} step={1} value={quantity} disabled={status === "adding"} onChange={event => setQuantity(option, Number(event.target.value))} className="w-14 rounded border bg-background p-2 text-center text-base" />
                    <Button type="button" variant="outline" size="icon" aria-label={`Add one ${group.title} ${option.title}`} disabled={status === "adding" || quantity >= max} onClick={() => setQuantity(option, quantity + 1)}>+</Button>
                  </div>
                ) : <span id={fieldId} className="text-sm text-muted-foreground">{option.max === 0 ? "Sold out" : "All available stock in cart"}</span>}
              </div>
            )
          })}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-background p-4 shadow-sm">
        <div aria-live="polite">
          <p className="font-semibold">{count} {count === 1 ? "roll" : "rolls"} selected</p>
          {!isLoading && status !== "added" && nextTier && (
            <p>Add {remaining} more eligible {remaining === 1 ? "roll" : "rolls"} to unlock {nextTier.discount_percent}% off.</p>
          )}
          {!isLoading && status !== "added" && !nextTier && topTier && (
            <p>Highest discount reached: {topTier.discount_percent}% off eligible rolls when added to your cart.</p>
          )}
          {items.length > 100 && <p>Select at most 100 variants each time you add a mix.</p>}
          {status === "added" && <p>Mix added. <Link href="/cart" className="underline">View cart and savings</Link></p>}
          {status === "review" && <p className="text-destructive">We couldn’t verify this cart for mix changes. Your selection is still here. <Link href="/cart" className="underline">Review your existing cart</Link> to continue checkout.</p>}
          {status === "error" && <p className="text-destructive">We couldn’t confirm the mix was added. Your selection is still here. <Link href="/cart" className="underline">Check your cart</Link> before trying again.</p>}
        </div>
        <Button type="button" onClick={add} disabled={isLoading || !count || items.length > 100 || status === "adding"}>
          {status === "adding" ? "Adding rolls…" : "Add mix to cart"}
        </Button>
      </div>
    </div>
  )
}
