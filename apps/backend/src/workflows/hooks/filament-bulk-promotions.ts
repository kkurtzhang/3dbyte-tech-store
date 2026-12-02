import type { IPromotionModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { getActiveFilamentTiers } from "../../lib/filament-bulk/offer"
import { buildFilamentPromotionContext, readFilamentBulkConfig } from "../../lib/filament-bulk/pricing"

updateCartPromotionsWorkflow.hooks.setPromotionContext(async ({ cart }, { container }) => {
  const config = readFilamentBulkConfig()
  if (!config) return new StepResponse({ filament_bulk_tier: "none" })

  const context = buildFilamentPromotionContext(cart, config)
  if (context.filament_bulk_tier === "none") return new StepResponse({ filament_bulk_tier: "none" })

  const tiers = await getActiveFilamentTiers(container.resolve<IPromotionModuleService>(Modules.PROMOTION))
  return new StepResponse(tiers ? context : { filament_bulk_tier: "none" })
})
