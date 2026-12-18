import type { ExecArgs, IPromotionModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { resolveFilamentBulkConfig } from "../lib/filament-bulk/config"
import { FILAMENT_CODES, FILAMENT_TIERS } from "../lib/filament-bulk/pricing"

// Creates the pair as drafts, never overwriting or activating an existing offer.
export default async function prepareFilamentBulkPromotions({ container }: ExecArgs) {
  if (!await resolveFilamentBulkConfig(container)) throw new Error("Select eligible filament variants before preparing the offer.")
  const rates = [Number(process.env.FILAMENT_BULK_5_PERCENT), Number(process.env.FILAMENT_BULK_10_PERCENT)]
  if (!rates.every(rate => Number.isFinite(rate) && rate > 0 && rate < 100) || rates[0] >= rates[1]) {
    throw new Error("Set margin-approved percentage rates with 0 < 5-roll rate < 10-roll rate < 100.")
  }

  const service = container.resolve<IPromotionModuleService>(Modules.PROMOTION)
  const codes = FILAMENT_TIERS.map(tier => FILAMENT_CODES[tier])
  if ((await service.listPromotions({ code: codes })).length) {
    throw new Error("A filament bulk promotion already exists. Review the existing drafts instead of overwriting them.")
  }

  await service.createPromotions(FILAMENT_TIERS.map((tier, index) => ({
    code: FILAMENT_CODES[tier],
    type: "standard",
    status: "draft",
    is_automatic: true,
    rules: [{ attribute: "filament_bulk_tier", operator: "eq", values: [String(tier)] }],
    application_method: {
      type: "percentage",
      target_type: "items",
      allocation: "across",
      value: rates[index],
      target_rules: [{ attribute: "items.filament_bulk_eligible", operator: "eq", values: ["yes"] }],
    },
  })))

  container.resolve("logger").info("Created both filament bulk promotions as drafts; nothing was activated.")
}
