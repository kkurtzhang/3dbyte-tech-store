import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { createCartWorkflow } from "@medusajs/medusa/core-flows"
import { Modules } from "@medusajs/framework/utils"
import { db } from "../../../lib/cart-ownership/authority"

const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const NewShoppingCart = z.object({
  region_id: z.string().regex(/^reg_[\w-]{1,120}$/),
  mix_digest: digest,
  transfer_digest: digest,
}).strict().refine(data => data.mix_digest !== data.transfer_digest)

export async function POST(req: MedusaStoreRequest<z.infer<typeof NewShoppingCart>>, res: MedusaResponse) {
  const channels = req.publishable_key_context?.sales_channel_ids ?? []
  if (channels.length !== 1) return res.status(400).json({ message: "A single store channel is required." })
  const { region_id, mix_digest, transfer_digest } = req.validatedBody
  const actor = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id
  const { result } = await createCartWorkflow(req.scope).run({
    input: { region_id, sales_channel_id: channels[0], ...(actor ? {customer_id: actor} : {}) },
  })
  // No caller-supplied cart ID and no upsert: only this just-created cart can receive a grant.
  if (!actor) {
    try {
      await db(req.scope)("shopping_cart_grant").insert({
        cart_id: result.id, mix_digest, transfer_digest, expires_at: new Date(Date.now() + 60 * 60 * 1000),
      })
    } catch {
      // Only a newly-created, unreturned empty cart can be cleaned up here.
      // A failed cleanup remains inaccessible to guest mix and transfer.
      await req.scope.resolve(Modules.CART).deleteCarts([result.id])
      throw new Error("Could not initialise shopping cart")
    }
  }
  res.setHeader("Cache-Control", "no-store")
  res.status(200).json({ id: result.id, guest: !actor })
}
