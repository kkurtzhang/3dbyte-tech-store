import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { getActiveFilamentTiers } from "../offer"
import { readFilamentRates, saveFilamentRates, SaveFilamentRatesSchema } from "../rates"

function mockPromotions(statuses = ["active", "draft"], initialized = true) {
  const stored = initialized ? [5, 10].map((minimum, index) => ({
    id: `promo_${minimum}`,
    code: `FILAMENT-MIX-${minimum}`,
    type: "standard",
    status: statuses[index],
    application_method: { type: "percentage", target_type: "items", allocation: "across", value: 2 * minimum },
  })) : []
  const service = {
    listPromotions: jest.fn(async () => stored),
    updatePromotions: jest.fn(async (input: Array<{id: string; application_method: {value: number}}>) => {
      for (const row of input) {
        const current = stored.find(item => item.id === row.id)
        if (!current) throw new Error("Fixture expects an existing promotion")
        current.application_method.value = row.application_method.value
      }
      return stored
    }),
  }
  let queue: Promise<unknown> = Promise.resolve()
  const locking = { execute: jest.fn((_key: string, work: () => Promise<unknown>) => {
    const next = queue.then(work)
    queue = next.catch(() => null)
    return next
  }) }
  const scope = { resolve: (module: string) => module === Modules.LOCKING ? locking : service } as unknown as MedusaContainer
  return { scope, service, stored, locking }
}

const expected = { five: 10, ten: 20 }
const adjusted = { five: 10.29, ten: 23.01 }

describe("Medusa-managed filament rates", () => {
  it("validates precise whole and hundredth percentages without changing the existing pair", () => {
    for (const rates of [adjusted, { five: 0.01, ten: 99.99 }, { five: 10, ten: 20 }]) {
      expect(SaveFilamentRatesSchema.safeParse({ rates, expected }).success).toBe(true)
    }
    for (const rates of [
      { five: 0, ten: 20 }, { five: 10, ten: 100 }, { five: -1, ten: 20 },
      { five: 10, ten: 10 }, { five: 20, ten: 10 }, { five: 10.001, ten: 20 },
      { five: 10, ten: 20, status: "active" }, { five: NaN, ten: 20 },
    ]) expect(SaveFilamentRatesSchema.safeParse({ rates, expected }).success).toBe(false)
  })

  it("updates only the values of both existing promotions in one native call without activating a draft", async () => {
    const { scope, service, stored } = mockPromotions()
    await expect(readFilamentRates(scope)).resolves.toEqual({ rates: expected, active: false })
    await expect(saveFilamentRates(scope, { rates: adjusted, expected })).resolves.toEqual({
      rates: adjusted, active: false,
    })
    expect(service.updatePromotions).toHaveBeenCalledTimes(1)
    expect(service.updatePromotions).toHaveBeenCalledWith([
      { id: "promo_5", application_method: { value: adjusted.five } },
      { id: "promo_10", application_method: { value: adjusted.ten } },
    ])
    expect(stored.map(promotion => promotion.status)).toEqual(["active", "draft"])
    await expect(getActiveFilamentTiers(scope.resolve(Modules.PROMOTION))).resolves.toBeNull()
  })

  it("lets one simultaneous editor save and exposes exactly those rates to checkout", async () => {
    const { scope, service, locking } = mockPromotions(["active", "active"])
    const [first, stale] = await Promise.all([
      saveFilamentRates(scope, { rates: adjusted, expected }),
      saveFilamentRates(scope, { rates: { five: 5, ten: 15 }, expected }),
    ])
    expect(first).toEqual({ rates: adjusted, active: true })
    expect(stale).toBeNull()
    expect(locking.execute).toHaveBeenCalledWith("filament-bulk:promotion-rates", expect.any(Function), {
      provider: "locking-postgres", timeout: 10,
    })
    expect(service.updatePromotions).toHaveBeenCalledTimes(1)
    await expect(getActiveFilamentTiers(scope.resolve(Modules.PROMOTION))).resolves.toEqual([
      { minimum: 5, discount_percent: adjusted.five },
      { minimum: 10, discount_percent: adjusted.ten },
    ])
  })

  it("does not create missing promotions or write an unchanged pair", async () => {
    const missing = mockPromotions(undefined, false)
    await expect(readFilamentRates(missing.scope)).resolves.toEqual({ rates: null, active: false })
    await expect(saveFilamentRates(missing.scope, { rates: adjusted, expected })).resolves.toBeNull()
    expect(missing.service.updatePromotions).not.toHaveBeenCalled()

    const matching = mockPromotions()
    await expect(saveFilamentRates(matching.scope, { rates: expected, expected })).resolves.toEqual({
      rates: expected, active: false,
    })
    expect(matching.service.updatePromotions).not.toHaveBeenCalled()
  })
})
