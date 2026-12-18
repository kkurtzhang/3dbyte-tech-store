import { getPromotionSavingsRows } from "../promotion-savings"

const base = { currencyCode: "aud", discountTotal: 18.475 }

describe("getPromotionSavingsRows", () => {
  it("attributes a 5-roll reduction and reconciles the actual staging half-cent", () => {
    expect(getPromotionSavingsRows({
      ...base, subtotal: 184.75, shipping: 13.88, total: 180.155,
      items: [
        { discount_total: 10.485, adjustments: [{ code: "FILAMENT-MIX-5", amount: 10.485 }] },
        { discount_total: 7.99, adjustments: [{ code: "FILAMENT-MIX-5", amount: 7.99 }] },
      ],
    })).toEqual([{ key: "filament-5", label: "5-roll bulk discount", amount: 18.47 }])
  })

  it("uses actual mixed adjustment amounts and supports tax-inclusive and exclusive allocations", () => {
    expect(getPromotionSavingsRows({
      currencyCode: "aud", discountTotal: 33,
      items: [{
        discount_total: 33,
        tax_lines: [{ rate: 10 }],
        adjustments: [
          { code: "FILAMENT-MIX-10", amount: 20 },
          { code: "WELCOME", amount: 11, is_tax_inclusive: true },
        ],
      }],
    })).toEqual([
      { key: "filament-10", label: "10-roll bulk discount", amount: 22 },
      { key: "other", label: "Other discounts", amount: 11 },
    ])
  })

  it("does not treat a coupon code without an adjustment as an applied bulk deal", () => {
    expect(getPromotionSavingsRows({ ...base, items: [{ adjustments: [{ code: "FILAMENT-MIX-5" }] }] }))
      .toEqual([{ key: "other", label: "Discount", amount: 18.48 }])
    expect(getPromotionSavingsRows({ ...base, discountTotal: 0 })).toEqual([])
  })

  it("leaves genuine price mismatches visible rather than inventing savings", () => {
    expect(getPromotionSavingsRows({
      ...base, subtotal: 100, shipping: 20, total: 20,
    })).toEqual([{ key: "other", label: "Discount", amount: 18.48 }])
  })

  it("preserves zero-valued authoritative line discounts after a return", () => {
    expect(getPromotionSavingsRows({
      currencyCode: "aud", discountTotal: 5,
      items: [{ discount_total: 0, adjustments: [{ code: "FILAMENT-MIX-5", amount: 5 }] }],
    })).toEqual([{ key: "other", label: "Discount", amount: 5 }])
  })
})
