"use client"

import { useEffect, useState } from "react"
import { loadCartFilamentOffer } from "@/app/actions/filament-catalogue"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"
import type { MedusaCart } from "@/lib/medusa/types"
import { FilamentCartProgress } from "./filament-cart-progress"

export function FilamentCartOffer({ cart, enabled }: { cart: MedusaCart; enabled: boolean }) {
  const [offer, setOffer] = useState<FilamentBulkOffer | null>(null)
  const currency = cart.region?.currency_code
  useEffect(() => {
    if (!enabled || currency !== "aud") {
      setOffer(null)
      return
    }

    let ignore = false
    void loadCartFilamentOffer().then(
      result => { if (!ignore) setOffer(result) },
      () => { if (!ignore) setOffer(null) },
    )
    return () => { ignore = true }
  }, [currency, enabled])

  return enabled && offer ? <FilamentCartProgress cart={cart} offer={offer} /> : null
}
