"use server"
import { cookies } from "next/headers"
import { z } from "zod"
import { createShoppingCart } from "@/lib/medusa/shopping-cart.server"
import {
  addBundleToCart, addPromotionCode, addToCart, deleteLineItem, getCart, removeBundleFromCart,
  removePromotionCode, updateBundleInCart, updateLineItem,
} from "@/lib/medusa/cart"
import { isCommerceReviewIngress } from "@/lib/commerce-preview/review-ingress"
import { getScopedCartId, scopedCartCookies } from "@/lib/commerce-preview/review-cart-cookie"

const id = z.string().regex(/^[a-zA-Z0-9_-]{4,128}$/)
const qty = z.number().int().min(1).max(100)
const code = z.string().trim().min(1).max(100)
const input = z.discriminatedUnion("op", [
  z.object({ op: z.literal("read") }).strict(),
  z.object({ op: z.literal("ensure") }).strict(),
  z.object({ op: z.literal("add"), variantId: id, quantity: qty }).strict(),
  z.object({ op: z.literal("update"), lineItemId: id, quantity: qty }).strict(),
  z.object({ op: z.literal("remove"), lineItemId: id }).strict(),
  z.object({ op: z.literal("addBundle"), bundleId: id, quantity: qty,
    items: z.array(z.object({ item_id: id, variant_id: id }).strict()).min(1).max(40) }).strict(),
  z.object({ op: z.literal("updateBundle"), bundleId: id, quantity: qty }).strict(),
  z.object({ op: z.literal("removeBundle"), bundleId: id }).strict(),
  z.object({ op: z.literal("addPromotion"), promoCode: code }).strict(),
  z.object({ op: z.literal("removePromotion"), promoCode: code }).strict(),
])

/** The browser selects only the operation, never which cart to access. */
export async function reviewCartAction(value: unknown) {
  if (!isCommerceReviewIngress(process.env)) throw new Error("Review route not enabled")
  const data = input.safeParse(value)
  if (!data.success) throw new Error("Invalid preview cart update")
  const jar = await cookies()
  const current = getScopedCartId(jar)
  if (data.data.op === "read") return current ? getCart(current) : null
  const { op } = data.data
  let cartId = current
  if (!cartId && (op === "ensure" || op === "add" || op === "addBundle")) {
    const cart = await createShoppingCart({ persistRegion: true })
    cartId = cart.id
    for (const cookie of scopedCartCookies(cartId)) jar.set(cookie)
    if (op === "ensure") return cart
  }
  if (!cartId) throw new Error("No reviewed cart belongs to this browser")
  // This is not a transport/proxy: dispatch only these validated operations.
  switch (data.data.op) {
    case "ensure": return getCart(cartId)
    case "add": return addToCart({ cartId, ...data.data })
    case "update": return updateLineItem({ cartId, ...data.data })
    case "remove": return deleteLineItem({ cartId, ...data.data })
    case "addBundle": return addBundleToCart({ cartId, ...data.data })
    case "updateBundle": return updateBundleInCart({ cartId, ...data.data })
    case "removeBundle": return removeBundleFromCart({ cartId, ...data.data })
    case "addPromotion": return addPromotionCode({ cartId, ...data.data })
    case "removePromotion": return removePromotionCode({ cartId, ...data.data })
  }
}
