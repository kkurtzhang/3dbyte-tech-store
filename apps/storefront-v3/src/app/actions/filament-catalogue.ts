"use server"

import { getFilamentBulkOffer, getFilamentMixCatalogue } from "@/lib/medusa/filament-bulk"
import { getPricingContext } from "@/lib/medusa/regions.server"

export async function loadCartFilamentOffer() {
  const pricing = await getPricingContext()
  return pricing.currency_code === "aud" ? getFilamentBulkOffer() : null
}

export async function loadCartFilamentCatalogue() {
  return getFilamentMixCatalogue(await getPricingContext())
}
