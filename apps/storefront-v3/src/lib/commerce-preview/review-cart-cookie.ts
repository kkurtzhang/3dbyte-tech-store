import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { isCommerceReviewIngress } from "./review-ingress"
import { getOrderAccessTokenSecret } from "@/lib/order-access/cookie"

export const CART_COOKIE = "_medusa_cart_id"
const BINDING_COOKIE = "__Host-3db_preview_cart"
const MAX_AGE = 2 * 60 * 60
const CART = /^cart_[A-Za-z0-9_-]{4,123}$/

interface CookieReader { get(name: string): { value: string } | undefined }

function sign(id: string, expiry: number) {
  return createHmac("sha256", getOrderAccessTokenSecret())
    .update("commerce-review-cart-v1:" + id + ":" + expiry).digest("hex")
}

export function getScopedCartId(jar: CookieReader) {
  const id = jar.get(CART_COOKIE)?.value
  if (!isCommerceReviewIngress(process.env)) return id
  const binding = jar.get(BINDING_COOKIE)?.value ?? ""
  if (!id || !CART.test(id) || !/^\d{10}\.[a-f0-9]{64}$/.test(binding)) return undefined
  const [expiry, mac] = binding.split(".")
  const until = Number(expiry)
  const now = Math.floor(Date.now() / 1000)
  if (until <= now || until > now + MAX_AGE) return undefined
  try {
    return timingSafeEqual(Buffer.from(mac, "hex"), Buffer.from(sign(id, until), "hex")) ? id : undefined
  } catch { return undefined }
}

export function scopedCartCookies(id: string) {
  if (!CART.test(id)) throw new Error("Invalid preview cart")
  const until = Math.floor(Date.now() / 1000) + MAX_AGE
  const options = { secure: true, httpOnly: true, path: "/", sameSite: "lax" as const, maxAge: MAX_AGE }
  return [
    { name: CART_COOKIE, value: id, ...options },
    { name: BINDING_COOKIE, value: until + "." + sign(id, until), ...options },
  ]
}
