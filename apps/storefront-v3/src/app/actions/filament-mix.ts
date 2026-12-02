"use server"

import { cookies } from "next/headers"
import { z } from "zod"
import { CUSTOMER_TOKEN_COOKIE } from "@/lib/auth/session-cookies"
import { sdk } from "@/lib/medusa/client"

const selection = z.array(z.object({
  variant_id: z.string().regex(/^variant_[\w-]+$/).max(128),
  quantity: z.number().int().min(1).max(100),
})).min(1).max(100)

export async function addFilamentMixAction(expectedCartId: string, items: z.infer<typeof selection>) {
  const parsed = selection.safeParse(items)
  const jar = await cookies()
  const cartId = jar.get("_medusa_cart_id")?.value
  if (!parsed.success || !cartId || cartId !== expectedCartId || !/^cart_[\w-]+$/.test(cartId)) return { success: false }

  const token = jar.get(CUSTOMER_TOKEN_COOKIE)?.value
  try {
    await sdk.client.fetch(`/store/carts/${cartId}/filament-mix`, {
      method: "POST",
      body: { items: parsed.data },
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
    return { success: true }
  } catch {
    return { success: false }
  }
}
