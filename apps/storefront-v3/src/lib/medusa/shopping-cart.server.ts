import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { cookies } from "next/headers"
import { CUSTOMER_TOKEN_COOKIE } from "@/lib/auth/session-cookies"
import { sdk } from "./client"
import { getCart } from "./cart"
import { getPricingContext, persistPricingContext } from "./regions.server"

import { GRANT_COOKIE, grantCookie } from "./shopping-proof.server"
const digest = (secret: string) => createHash("sha256").update(secret).digest("hex")

// Only this fresh-cart action creates a secret, never a lookup of an existing ID.
// Each purpose has its own 256-bit random capability. Only digests go to storage.
export async function createShoppingCart({ persistRegion = false } = {}) {
  const pricing = await getPricingContext()
  if (persistRegion) await persistPricingContext(pricing)
  const jar = await cookies()
  const token = jar.get(CUSTOMER_TOKEN_COOKIE)?.value
  const mix = randomBytes(32).toString("hex")
  const transfer = randomBytes(32).toString("hex")
  const { id, guest } = await sdk.client.fetch<{ id: string; guest: boolean }>("/store/shopping-carts", {
    method: "POST",
    headers: token ? { Authorization: "Bearer " + token } : undefined,
    body: { region_id: pricing.region_id, mix_digest: digest(mix), transfer_digest: digest(transfer) },
  })
  if (!/^cart_[\w-]+$/.test(id) || guest !== !token) throw new Error("Could not create shopping cart")
  const cart = await getCart(id)
  if (guest) jar.set(grantCookie([id, mix, transfer].join(".")))
  else jar.delete(GRANT_COOKIE)
  return cart
}
