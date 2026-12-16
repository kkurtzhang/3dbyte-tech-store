import type { IPromotionModuleService } from "@medusajs/framework/types"
import { FILAMENT_CODES, FILAMENT_TIERS } from "./pricing"

export async function getActiveFilamentTiers(promotions: IPromotionModuleService) {
  const codes = FILAMENT_TIERS.map(tier => FILAMENT_CODES[tier])
  const active = await promotions.listPromotions(
    { code: codes, is_automatic: true, status: ["active"] },
    { relations: ["application_method"] },
  )
  const tiers = FILAMENT_TIERS.map(minimum => {
    const promotion = active.find(item => item.code === FILAMENT_CODES[minimum])
    const method = promotion?.application_method
    const valid = !promotion?.campaign_id && promotion?.type === "standard" &&
      method?.type === "percentage" && method.target_type === "items" && method.allocation === "across"
    return { minimum, discount_percent: valid ? Number(method.value) : NaN }
  })
  const [first, second] = tiers
  return first.discount_percent > 0 && first.discount_percent < second.discount_percent &&
    second.discount_percent < 100 ? tiers : null
}
