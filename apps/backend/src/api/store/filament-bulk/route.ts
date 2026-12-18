import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { IPromotionModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { getActiveFilamentTiers } from "../../../lib/filament-bulk/offer"
import { resolveFilamentBulkConfig } from "../../../lib/filament-bulk/config"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const config = await resolveFilamentBulkConfig(req.scope)
  if (!config) return res.json({ offer: null })

  const tiers = await getActiveFilamentTiers(req.scope.resolve<IPromotionModuleService>(Modules.PROMOTION))
  return res.json({ offer: tiers
    ? { tiers, product_ids: config.productIds, variant_ids: [...config.variantProducts.keys()] }
    : null })
}
