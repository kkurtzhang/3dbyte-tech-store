"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { useCart } from "@/context/cart-context"
import { formatCustomerPrice } from "@/lib/pricing/customer-pricing"
import { countEligibleCartRolls } from "../lib/eligible-cart-rolls"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"

type Option = { id: string; title: string; regularPrice: number; max: number }
type Group = { id: string; title: string; options: Option[] }

export function FilamentMixPicker({ groups, offer }: { groups: Group[]; offer: FilamentBulkOffer }) {
  const { cart, isLoading, addFilamentMix } = useCart()
  const { tiers } = offer
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [status, setStatus] = useState<"idle" | "adding" | "added" | "error" | "review">("idle")
  const submitting = useRef(false)
  const items = Object.entries(quantities).filter(([, quantity]) => quantity > 0)
  const count = items.reduce((sum, [, quantity]) => sum + quantity, 0)

  const projectedCount = count + countEligibleCartRolls(cart, offer.variant_ids)
  const nextTier = tiers.find(tier => tier.minimum > projectedCount)
  const topTier = tiers.at(-1)
  const remaining = nextTier ? nextTier.minimum - projectedCount : 0

  function setQuantity(option: Option, value: number) {
    setQuantities(current => ({ ...current, [option.id]: Math.max(0, Math.min(Math.trunc(value || 0), option.max)) }))
    setStatus("idle")
  }

  async function add() {
    if (submitting.current || items.length === 0) return
    submitting.current = true
    setStatus("adding")
    try {
      await addFilamentMix(items.map(([variant_id, quantity]) => ({ variant_id, quantity })))
      setQuantities({})
      setStatus("added")
    } catch (error) {
      setStatus(error instanceof Error && error.message === "REVIEW_EXISTING_CART" ? "review" : "error")
    } finally {
      submitting.current = false
    }
  }

  return (
    <div className="space-y-6">
      <ul aria-label="Discount tiers" className="flex flex-wrap gap-3">
        {tiers.map(tier => (
          <li key={tier.minimum} className="rounded-lg border bg-muted/30 px-4 py-3">
            <strong>{tier.minimum}+ rolls</strong><span className="ml-2">{tier.discount_percent}% off</span>
          </li>
        ))}
      </ul>
      {groups.map(group => (
        <fieldset key={group.id} className="space-y-3 rounded-lg border p-4">
          <legend className="px-2 text-lg font-semibold">{group.title}</legend>
          {group.options.map(option => (
            <div key={option.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0">
              <div>
                <label htmlFor={option.id} className="block font-medium">{option.title}</label>
                <p className="text-sm text-muted-foreground">{formatCustomerPrice(option.regularPrice, "AUD")} regular price</p>
              </div>
              {option.max > 0 ? (
                <div className="flex items-center gap-1">
                  <Button type="button" variant="outline" size="icon" aria-label={`Remove one ${group.title} ${option.title}`} disabled={status === "adding" || !quantities[option.id]} onClick={() => setQuantity(option, (quantities[option.id] ?? 0) - 1)}>−</Button>
                  <input id={option.id} aria-label={`${group.title} ${option.title} quantity`} type="number" inputMode="numeric" min={0} max={option.max} step={1} value={quantities[option.id] ?? 0} disabled={status === "adding"} onChange={event => setQuantity(option, Number(event.target.value))} className="w-14 rounded border bg-background p-2 text-center text-base" />
                  <Button type="button" variant="outline" size="icon" aria-label={`Add one ${group.title} ${option.title}`} disabled={status === "adding" || (quantities[option.id] ?? 0) >= option.max} onClick={() => setQuantity(option, (quantities[option.id] ?? 0) + 1)}>+</Button>
                </div>
              ) : <span id={option.id} className="text-sm text-muted-foreground">Sold out</span>}
            </div>
          ))}
        </fieldset>
      ))}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-background p-4 shadow-sm">
        <div aria-live="polite">
          <p className="font-semibold">{count} {count === 1 ? "roll" : "rolls"} selected</p>
          {!isLoading && status !== "added" && nextTier && (
            <p>Add {remaining} more eligible {remaining === 1 ? "roll" : "rolls"} to unlock {nextTier.discount_percent}% off.</p>
          )}
          {!isLoading && status !== "added" && !nextTier && topTier && (
            <p>Highest discount reached: {topTier.discount_percent}% off eligible rolls when added to your cart.</p>
          )}
          {status === "added" && <p>Mix added. <Link href="/cart" className="underline">View cart and savings</Link></p>}
          {status === "review" && <p className="text-destructive">We couldn’t verify this cart for mix changes. Your selection is still here. <Link href="/cart" className="underline">Review your existing cart</Link> to continue checkout.</p>}
          {status === "error" && <p className="text-destructive">We couldn’t confirm the mix was added. Your selection is still here. <Link href="/cart" className="underline">Check your cart</Link> before trying again.</p>}
        </div>
        <Button type="button" onClick={add} disabled={!count || items.length > 100 || status === "adding"}>
          {status === "adding" ? "Adding rolls…" : "Add mix to cart"}
        </Button>
      </div>
    </div>
  )
}
