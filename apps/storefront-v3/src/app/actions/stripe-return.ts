"use server"

import { cookies } from "next/headers"
import { getScopedCartId } from "@/lib/commerce-preview/review-cart-cookie"
import {
  matchesPayment,
  RETURN_COOKIE,
  stripeSession,
} from "@/features/checkout/stripe-return-proof"
import { getCart } from "@/lib/medusa/cart"
import { completeCartAction } from "./checkout"

async function currentSession(intent: string) {
  const jar = await cookies()
  const cartId = getScopedCartId(jar)
  if (!cartId || !matchesPayment(cartId, intent, jar.get(RETURN_COOKIE)?.value))
    return null

  const cart = await getCart(cartId)
  const session = stripeSession(cart.payment_collection)
  if (cart.id !== cartId || !session || session.data.id !== intent) return null
  return { cartId, session }
}

export async function inspectStripeReturn(intent: string) {
  try {
    const current = await currentSession(intent)
    if (!current) return { state: "unavailable" } as const
    const { session } = current
    if (session.status === "authorized" || session.status === "captured") {
      return { state: "ready" } as const
    }
    // The browser may arrive before Medusa receives the signed webhook.
    const clientSecret = session.data.client_secret
    if (!clientSecret?.startsWith(intent + "_secret_"))
      return { state: "pending" } as const
    return { state: "check", clientSecret } as const
  } catch {
    return { state: "pending" } as const
  }
}

export async function finishStripeReturn(intent: string) {
  try {
    // Re-read the proof and active session on every POST. Medusa, not the
    // browser, authorizes payment and resolves the order under its cart lock.
    const current = await currentSession(intent)
    if (!current) return { state: "unavailable" } as const
    const result = await completeCartAction()
    if (!result.success || !result.order?.id)
      return { state: "pending" } as const
    return {
      state: "confirmed",
      orderId: result.order.id,
      cartId: current.cartId,
    } as const
  } catch {
    return { state: "pending" } as const
  }
}
