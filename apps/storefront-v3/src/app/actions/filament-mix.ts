"use server"

import { getScopedCartId } from "@/lib/commerce-preview/review-cart-cookie"

import { cookies } from "next/headers"
import { z } from "zod"
import { CUSTOMER_TOKEN_COOKIE } from "@/lib/auth/session-cookies"
import { GRANT_COOKIE, grantCookie, shoppingProof } from "@/lib/medusa/shopping-proof.server"
import { sdk } from "@/lib/medusa/client"

const selection = z.array(z.object({
  variant_id: z.string().regex(/^variant_[\w-]+$/).max(128),
  quantity: z.number().int().min(1).max(100),
})).min(1).max(100)

export async function addFilamentMixAction(expectedCartId: string, items: z.infer<typeof selection>, operation: string) {
  const parsed = selection.safeParse(items)
  const jar = await cookies()
  const cartId = getScopedCartId(jar)
  if (!z.string().uuid().safeParse(operation).success || !parsed.success || !cartId || cartId !== expectedCartId || !/^cart_[\w-]+$/.test(cartId)) return { success: false }

  const token = jar.get(CUSTOMER_TOKEN_COOKIE)?.value
  const grant = jar.get(GRANT_COOKIE)?.value
  const proof = shoppingProof(grant, cartId, "mix")
  if (!token && !proof["x-shopping-proof"]) return { success: false, reviewCart: true }
  try {
    await sdk.client.fetch(`/store/carts/${cartId}/filament-mix`, {
      method: "POST",
      body: { items: parsed.data, operation },
      headers: token ? { Authorization: `Bearer ${token}` } : proof,
    })
    if (!token && grant) jar.set(grantCookie(grant))
    return { success: true }
  } catch (error) {
    return { success: false, reviewCart: (error as { status?: number } | null)?.status === 404 }
  }
}
