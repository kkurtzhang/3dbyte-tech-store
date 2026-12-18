import type { ILockingModule, IPromotionModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { readFilamentPromotionPair } from "./offer"

const RatePairSchema = z.object({ five: z.number(), ten: z.number() }).strict()
const cents = z.number().gt(0).lt(100).multipleOf(0.01)

export const SaveFilamentRatesSchema = z.object({
  rates: z.object({ five: cents, ten: cents }).strict()
    .refine(({ five, ten }) => five < ten, { path: ["ten"], message: "The 10-roll discount must be greater than the 5-roll discount." }),
  expected: RatePairSchema,
}).strict()

type RatePair = z.infer<typeof RatePairSchema>
type RateState = { rates: RatePair | null; active: boolean }

function display(pair: Awaited<ReturnType<typeof readFilamentPromotionPair>>): RateState {
  return pair
    ? { rates: { five: pair.five.discount_percent, ten: pair.ten.discount_percent }, active: pair.active }
    : { rates: null, active: false }
}

export async function readFilamentRates(scope: MedusaContainer): Promise<RateState> {
  return display(await readFilamentPromotionPair(scope.resolve<IPromotionModuleService>(Modules.PROMOTION)))
}

export async function saveFilamentRates(
  scope: MedusaContainer,
  data: z.infer<typeof SaveFilamentRatesSchema>,
): Promise<RateState | null> {
  const locking = scope.resolve<ILockingModule>(Modules.LOCKING)
  return locking.execute("filament-bulk:promotion-rates", async () => {
    const promotions = scope.resolve<IPromotionModuleService>(Modules.PROMOTION)
    const current = await readFilamentPromotionPair(promotions)
    if (!current || current.five.discount_percent !== data.expected.five ||
        current.ten.discount_percent !== data.expected.ten) return null
    if (data.rates.five === data.expected.five && data.rates.ten === data.expected.ten) return display(current)

    // Pinned Medusa updatePromotions_ wraps both method changes in one native
    // database transaction. No rates table or promotion activation changes.
    await promotions.updatePromotions([
      { id: current.five.id, application_method: { value: data.rates.five } },
      { id: current.ten.id, application_method: { value: data.rates.ten } },
    ])
    return display(await readFilamentPromotionPair(promotions))
  }, { provider: "locking-postgres", timeout: 10 })
}
