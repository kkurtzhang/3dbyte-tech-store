import type { IPromotionModuleService } from "@medusajs/framework/types"
import { FILAMENT_CODES, FILAMENT_TIERS } from "./pricing"

export async function readFilamentPromotionPair(promotions: IPromotionModuleService) {
  const configured = await promotions.listPromotions(
    { code: FILAMENT_TIERS.map(tier => FILAMENT_CODES[tier]), is_automatic: true },
    { relations: ["application_method"] },
  )
  const tiers = FILAMENT_TIERS.map(minimum => {
    const promotion = configured.find(item => item.code === FILAMENT_CODES[minimum])
    const method = promotion?.application_method
    if (!promotion || promotion.campaign_id || promotion.type !== "standard" ||
        method?.type !== "percentage" || method.target_type !== "items" ||
        method.allocation !== "across" || method.value == null) return null

    const discount_percent = Number(method.value)
    if (!Number.isFinite(discount_percent)) return null
    return { minimum, discount_percent, id: promotion.id, status: promotion.status }
  })
  const [five, ten] = tiers
  if (!five || !ten) return null
  return {
    five,
    ten,
    active: five.status === "active" && ten.status === "active" &&
      five.discount_percent > 0 && five.discount_percent < ten.discount_percent && ten.discount_percent < 100,
  }
}

export async function getActiveFilamentTiers(promotions: IPromotionModuleService) {
  const pair = await readFilamentPromotionPair(promotions)
  return pair?.active
    ? [pair.five, pair.ten].map(({ minimum, discount_percent }) => ({ minimum, discount_percent }))
    : null
}
