import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { IPromotionModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { randomUUID } from "node:crypto"
import { addShoppingCartMix } from "../../../../../workflows/add-shopping-cart-mix"
import { checkOwner, isConfirmedMix, mixSelectionHash, proofDigest } from "../../../../../lib/cart-ownership/authority"
import { getActiveFilamentTiers } from "../../../../../lib/filament-bulk/offer"
import { resolveFilamentBulkConfig } from "../../../../../lib/filament-bulk/config"

export const FilamentMixSchema = z.object({
  operation: z.string().uuid(),
  items: z.array(z.object({
    variant_id: z.string().regex(/^variant_[\w-]+$/).max(128),
    quantity: z.number().int().min(1).max(100),
  }).strict()).min(1).max(100),
}).strict().refine(({ items }) => new Set(items.map(item => item.variant_id)).size === items.length, {
  message: "Include each filament option only once.",
})

export async function POST(req: MedusaStoreRequest<z.infer<typeof FilamentMixSchema>>, res: MedusaResponse) {
  const query = req.scope.resolve("query")
  const channels = req.publishable_key_context?.sales_channel_ids ?? []
  const actor = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id
  const cart = await checkOwner(req.scope, { id: req.params.id, actor, channels, digest: proofDigest(req.headers["x-shopping-proof"]) }, "mix")
  const salesChannel = cart.sales_channel_id
  if (!salesChannel || !channels.includes(salesChannel)) {
    return res.status(404).json({ message: "Cart not found." })
  }
  if (cart.currency_code !== "aud" || cart.completed_at) {
    return res.status(400).json({ message: "Mix & Match is available for open Australian carts." })
  }

  const { operation, items } = req.validatedBody
  if (await isConfirmedMix(req.scope, { cart_id: cart.id, operation_id: operation }, mixSelectionHash(items))) {
    return res.json({ added: true })
  }

  const config = await resolveFilamentBulkConfig(req.scope)
  if (!config || !await getActiveFilamentTiers(req.scope.resolve<IPromotionModuleService>(Modules.PROMOTION))) return res.status(404).json({ message: "Mix & Match is unavailable." })

  if (items.some(item => !config.variantProducts.has(item.variant_id))) {
    return res.status(400).json({ message: "One or more rolls are not eligible." })
  }

  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["id", "product.id", "product.status", "product.discountable", "product.sales_channels.id", "preorder_variant.status", "prices.amount", "prices.currency_code"],
    filters: { id: items.map(item => item.variant_id) },
  })
  const eligible = new Map(variants.filter(variant =>
    variant.product?.status === "published" &&
    variant.product.discountable === true &&
    config.variantProducts.get(variant.id) === variant.product.id &&
    variant.product.sales_channels?.some(channel => channel?.id === salesChannel) &&
    variant.preorder_variant?.status !== "enabled"
  ).map(variant => [variant.id, variant] as const))
  if (items.some(item => !eligible.has(item.variant_id))) {
    return res.status(400).json({ message: "One or more selected rolls are no longer available." })
  }

  // One native workflow checks inventory and prices before adding the selection.
  const lineItems = items.map(item => {
    // The product_variant graph projects linked prices not declared on ProductVariant.
    const variant = eligible.get(item.variant_id)
    const projectedVariant = variant as typeof variant & {
      prices?: Array<{ amount: number; currency_code: string }>
    }
    const regularPrice = projectedVariant?.prices?.find(price => price.currency_code === cart.currency_code)
    return {
      ...item,
      metadata: typeof regularPrice?.amount === "number" ? { regular_unit_price: regularPrice.amount } : {},
    }
  })
  await addShoppingCartMix(req.scope).run({ input: {
    id: cart.id, actor, channels, items: lineItems, lockOwner: randomUUID(),
    operation: req.validatedBody.operation, digest: proofDigest(req.headers["x-shopping-proof"]),
  } })
  return res.json({ added: true })
}
