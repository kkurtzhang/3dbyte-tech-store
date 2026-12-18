import {
  catalogueSize,
  catalogueLimitError,
  eligibleCategoryIds,
  mergeVariantSelection,
  sameSelection,
  updateVariantSelection,
} from "../filament-bulk-selection";

const firstId = "prod_p1";
const otherId = "prod_p2";

describe("filament bulk picker draft", () => {
  it("preserves variants elsewhere and does not mutate the saved catalogue", () => {
    const before = { [firstId]: ["variant_blue"], [otherId]: ["variant_red"] };
    const after = updateVariantSelection(before, firstId, "variant_white", true);
    expect(after).toEqual({
      [firstId]: ["variant_blue", "variant_white"],
      [otherId]: ["variant_red"],
    });
    expect(before[firstId]).toEqual(["variant_blue"]);
  });

  it("merges all current options without removing an existing selection across pages", () => {
    const result = mergeVariantSelection(
      { [firstId]: ["variant_existing", "variant_blue"] },
      firstId,
      ["variant_blue", "variant_white"],
    );
    expect(result[firstId]).toEqual(["variant_blue", "variant_existing", "variant_white"]);
  });

  it("drops the product row when the final variant is removed", () => {
    expect(
      updateVariantSelection({ [firstId]: ["variant_blue"] }, firstId, "variant_blue", false),
    ).toEqual({});
  });

  it("tests dirty state independent of order", () => {
    const saved = { [firstId]: ["variant_a", "variant_b"], [otherId]: ["variant_x"] };
    expect(sameSelection(saved, { [otherId]: ["variant_x"], [firstId]: ["variant_b", "variant_a"] })).toBe(true);
    expect(sameSelection(saved, { [otherId]: ["variant_x"], [firstId]: ["variant_b"] })).toBe(false);
  });

  it("permits 500 variants but rejects larger selections", () => {
    const selection = Object.fromEntries(
      Array.from({ length: 5 }, (_, p) => [
        "prod_" + p,
        Array.from({ length: 100 }, (_, v) => `variant_${p}_${v}`),
      ]),
    );
    expect(catalogueSize(selection)).toBe(500);
    expect(catalogueLimitError(selection)).toBeUndefined();
    expect(catalogueLimitError({ ...selection, [firstId]: ["variant_blue"] })).toMatch(/500/);
    expect(catalogueLimitError({ [firstId]: Array.from({ length: 101 }, (_, i) => `variant_${i}`) })).toMatch(/100 variants per product/);
  });
});

describe("filament category tree", () => {
  const cat = (id: string, parent_category_id: string | null, overrides: Record<string, unknown> = {}) => ({
    id,
    parent_category_id,
    handle: id,
    is_active: true,
    is_internal: false,
    ...overrides,
  });

  it("includes only reachable, active, public descendants", () => {
    expect(eligibleCategoryIds([
      cat("root", null, { handle: "filament" }),
      cat("petg", "root"),
      cat("opaque", "petg"),
      cat("folder", "root", { is_internal: true }),
      cat("private_child", "folder"),
      cat("retired", "root", { is_active: false }),
      cat("hardware", null),
    ])).toEqual(["root", "petg", "opaque"]);
  });

  it("fails closed when the active public filament root is missing", () => {
    expect(eligibleCategoryIds([cat("f", null, { handle: "filament", is_active: false })])).toEqual([]);
  });
});
