import { planBundleCartInventory } from "../utils/bundle-cart-inventory-plan";

describe("planBundleCartInventory", () => {
  it("checks projected demand across kits and standalone lines sharing an updated SKU", () => {
    const items = [
      { id: "blue-kit-component", variant_id: "cloth", quantity: 2 },
      { id: "white-kit-component", variant_id: "cloth", quantity: 4 },
      { id: "standalone-component", variant_id: "cloth", quantity: 1 },
      { id: "white-filament", variant_id: "white-roll", quantity: 2 },
      { id: "unrelated-item", variant_id: "other", quantity: 4 },
    ];
    const updates = [
      { selector: { id: "white-kit-component" }, data: { quantity: 6 } },
      { selector: { id: "white-filament" }, data: { quantity: 3 } },
    ];
    expect(planBundleCartInventory(items, updates)).toEqual([
      { variant_id: "cloth", quantity: 9 },
      { variant_id: "white-roll", quantity: 3 },
    ]);
    expect(items[1].quantity).toBe(4);
  });

  it("does not check unrelated or custom lines", () => {
    expect(
      planBundleCartInventory(
        [
          { id: "custom", variant_id: null, quantity: 1 },
          { id: "unrelated", variant_id: "other", quantity: 1 },
        ],
        [{ selector: { id: "custom" }, data: { quantity: 2 } }],
      ),
    ).toEqual([]);
  });
});
