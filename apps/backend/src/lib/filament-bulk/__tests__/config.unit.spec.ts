import type { MedusaContainer } from "@medusajs/framework/types"
import {
  readFilamentBulkSelection,
  resolveFilamentBulkConfig,
  SaveFilamentSelectionSchema,
} from "../config"

const selection = { prod_test: ["variant_test"] }
const env = { prod_previous: ["variant_previous"] }

function scopedRow(row: unknown, error?: Error) {
  const first = jest.fn(async () => {
    if (error) throw error
    return row
  })
  const where = jest.fn(() => ({ first }))
  const select = jest.fn(() => ({ where }))
  const sql = jest.fn(() => ({ select }))
  return { resolve: jest.fn(() => sql) } as unknown as MedusaContainer
}

describe("filament selection", () => {
  const previous = process.env.FILAMENT_BULK_CATALOG

  beforeEach(() => { process.env.FILAMENT_BULK_CATALOG = JSON.stringify(env) })
  afterEach(() => {
    if (previous === undefined) delete process.env.FILAMENT_BULK_CATALOG
    else process.env.FILAMENT_BULK_CATALOG = previous
  })

  it("uses the existing environment only before the first save", async () => {
    await expect(readFilamentBulkSelection(scopedRow(undefined))).resolves.toEqual({
      catalog: env, revision: 0, source: "environment",
    })
    const store = scopedRow({ revision: 3, catalog: selection })
    await expect(readFilamentBulkSelection(store)).resolves.toEqual({
      catalog: selection, revision: 3, source: "admin",
    })
    await expect(resolveFilamentBulkConfig(store)).resolves.toEqual({
      productIds: ["prod_test"],
      variantProducts: new Map([["variant_test", "prod_test"]]),
    })
  })

  it("treats an intentional empty override as off, even with the old environment set", async () => {
    await expect(resolveFilamentBulkConfig(scopedRow({ revision: 1, catalog: {} }))).resolves.toBeNull()
  })

  it("does not fall back to old eligibility on a database error", async () => {
    await expect(resolveFilamentBulkConfig(scopedRow(undefined, new Error("unavailable")))).rejects.toThrow("unavailable")
  })

  it("rejects an invalid persisted override instead of discarding it", async () => {
    await expect(resolveFilamentBulkConfig(scopedRow({ revision: 0, catalog: selection }))).rejects.toThrow("Stored filament selection")
    await expect(resolveFilamentBulkConfig(scopedRow({ revision: 1, catalog: null }))).rejects.toThrow("Stored filament selection")
  })

  it("accepts valid and empty selections but no unrecognized input", () => {
    expect(SaveFilamentSelectionSchema.safeParse({ revision: 1, catalog: selection }).success).toBe(true)
    expect(SaveFilamentSelectionSchema.safeParse({ revision: 0, catalog: {} }).success).toBe(true)
    expect(SaveFilamentSelectionSchema.safeParse({ revision: -1, catalog: {} }).success).toBe(false)
    expect(SaveFilamentSelectionSchema.safeParse({ revision: 1, catalog: {}, discount_percent: 80 }).success).toBe(false)
  })

  it.each([
    { other: ["variant_a"] },
    { prod_a: ["bad"] },
    { prod_a: [] },
    { prod_a: ["variant_a", "variant_a"] },
    { prod_a: ["variant_a"], prod_b: ["variant_a"] },
    { prod_a: Array.from({ length: 101 }, (_, i) => `variant_${i}`) },
    Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`prod_${i}`, [`variant_${i}`]])),
    Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`prod_${i}`,
      Array.from({ length: 100 }, (_, j) => `variant_${i}_${j}`)])),
  ])("rejects malformed, duplicated, or over-limit selections", (catalog) => {
    expect(SaveFilamentSelectionSchema.safeParse({ revision: 0, catalog }).success).toBe(false)
  })
})
