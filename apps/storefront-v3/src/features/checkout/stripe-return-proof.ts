import { z } from "zod"
import { getOrderAccessTokenSecret } from "@/lib/order-access/cookie"
import {
  createOrderAccessToken,
  verifyOrderAccessToken,
} from "@/lib/order-access/token"

export const RETURN_COOKIE = "_3db_stripe_return"
const TTL = 60 * 60
const intentId = z.string().regex(/^pi_[a-zA-Z0-9]{1,128}$/)
const cartId = z.string().regex(/^cart_[a-zA-Z0-9_-]{1,150}$/)
const paymentCollection = z.object({
  payment_sessions: z
    .array(
      z.object({
        provider_id: z.string(),
        status: z.string().optional(),
        data: z.object({ id: intentId, client_secret: z.string().nullish() }),
      })
    )
    .length(1),
})

// Keep the signed payload in a separate namespace from receipt IDs.
function subject(cart: string, intent: string) {
  return "stripe-return:" + cart + ":" + intent
}

export function stripeSession(collection: unknown) {
  const parsed = paymentCollection.safeParse(collection)
  if (!parsed.success) return null
  const session = parsed.data.payment_sessions[0]
  if (
    session.provider_id !== "pp_stripe_stripe" ||
    !["pending", "requires_more", "authorized", "captured"].includes(
      session.status ?? "pending"
    )
  ) {
    return null
  }
  return session
}

export function paymentProof(cart: string, collection: unknown) {
  const session = stripeSession(collection)
  if (
    !cartId.safeParse(cart).success ||
    !session?.data.client_secret?.startsWith(session.data.id + "_secret_")
  ) {
    throw new Error("Cannot verify this payment session")
  }
  return {
    name: RETURN_COOKIE,
    value: createOrderAccessToken({
      orderId: subject(cart, session.data.id),
      secret: getOrderAccessTokenSecret(),
      ttlSeconds: TTL,
    }),
    path: "/checkout",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: TTL,
  }
}

export function matchesPayment(cart: string, intent: string, token?: string) {
  return (
    cartId.safeParse(cart).success &&
    intentId.safeParse(intent).success &&
    verifyOrderAccessToken({
      orderId: subject(cart, intent),
      token,
      secret: getOrderAccessTokenSecret(),
    })
  )
}
