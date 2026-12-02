import { buildFilamentPromotionContext, readFilamentBulkConfig } from "../pricing"

const config = readFilamentBulkConfig('{"prod_a":["variant_a"],"prod_b":["variant_b"]}')!
const roll = (id: string, quantity: number) => ({
  variant_id: `variant_${id}`, product_id: `prod_${id}`, quantity, is_discountable: true,
})

describe("filament bulk promotion context", () => {
  it.each([[4, "none"], [5, "5"], [10, "10"], [9, "5"], [4, "none"]])(
    "recomputes the exclusive tier at %i eligible rolls", (count, tier) => {
      const items = [roll("a", 2), roll("b", count - 2), roll("other", 20)]
      const context = buildFilamentPromotionContext({ currency_code: "aud", items }, config)
      expect(context.filament_bulk_tier).toBe(tier)
      expect(context.items.map(item => item.filament_bulk_eligible)).toEqual(["yes", "yes", "no"])
      expect(items[0]).not.toHaveProperty("filament_bulk_eligible")
    }
  )

  it("does not count kit components, preorders, non-discountable, or mismatched products", () => {
    const items = [
      roll("a", 4),
      { ...roll("b", 10), metadata: { bundle_key: "kit" } },
      { ...roll("b", 10), metadata: { bundle_id: "legacy-kit" } },
      { ...roll("b", 10), metadata: { preorder_status: "enabled" } },
      { ...roll("b", 10), is_discountable: false },
      { ...roll("b", 10), product_id: "prod_other" },
    ]
    expect(buildFilamentPromotionContext({ currency_code: "aud", items }, config).filament_bulk_tier).toBe("none")
    expect(buildFilamentPromotionContext({ currency_code: "nzd", items }, config).items[0].filament_bulk_eligible).toBe("no")
    expect(buildFilamentPromotionContext({ currency_code: "aud", items }, null).items[0].filament_bulk_eligible).toBe("no")
  })

  it.each(["", "bad JSON", "[]", "{}", '{"weird":["variant_a"]}', '{"prod_a":["variant_a"],"prod_b":["variant_a"]}', '{"prod_a":[]}'])(
    "fails closed for %s", value => expect(readFilamentBulkConfig(value)).toBeNull()
  )
})
