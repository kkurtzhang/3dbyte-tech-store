import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { readFilamentBulkConfig, type FilamentBulkConfig } from "./pricing"

const TABLE = "filament_bulk_selection"
const ACTIVE_SELECTION = "active"
const MAX_REVISION = 2_147_483_647
const MAX_PRODUCTS = 100
const MAX_PRODUCT_VARIANTS = 100
const MAX_VARIANTS = 500

const productId = z.string().max(128).regex(/^prod_[\w-]+$/)
const variantId = z.string().max(128).regex(/^variant_[\w-]+$/)

export const FilamentCatalogSchema = z.record(productId, z.array(variantId).min(1).max(MAX_PRODUCT_VARIANTS))
  .refine(catalog => Object.keys(catalog).length <= MAX_PRODUCTS, "Select no more than 100 products.")
  .refine(catalog => Object.values(catalog).reduce((count, variants) => count + variants.length, 0) <= MAX_VARIANTS,
    "Select no more than 500 variants.")
  .refine(catalog => {
    const selected = Object.values(catalog).flat()
    return new Set(selected).size === selected.length
  }, "Select each variant only once.")

export const SaveFilamentSelectionSchema = z.object({
  catalog: FilamentCatalogSchema,
  revision: z.number().int().min(0).max(MAX_REVISION),
}).strict()

export type FilamentCatalog = z.infer<typeof FilamentCatalogSchema>
type SaveFilamentSelection = z.infer<typeof SaveFilamentSelectionSchema>
type FilamentSelection = SaveFilamentSelection & { source: "environment" | "admin" }
type SelectionRow = { revision: number; catalog: unknown }

const db = (scope: MedusaContainer) => scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)

function environmentCatalog(): FilamentCatalog {
  const config = readFilamentBulkConfig()
  if (!config) return {}
  const catalog: FilamentCatalog = Object.fromEntries(config.productIds.map(id => [id, []]))
  for (const [variant, product] of config.variantProducts) catalog[product].push(variant)
  return catalog
}

export async function readFilamentBulkSelection(scope: MedusaContainer): Promise<FilamentSelection> {
  // Only an absent singleton inherits the legacy environment. Infrastructure or corrupt data errors
  // must surface, otherwise a removed variant could reappear as eligible.
  const row = await db(scope)<SelectionRow>(TABLE).select("revision", "catalog")
    .where({ id: ACTIVE_SELECTION }).first()
  if (!row) return { catalog: environmentCatalog(), revision: 0, source: "environment" }

  const parsed = SaveFilamentSelectionSchema.safeParse(row)
  if (!parsed.success || parsed.data.revision === 0) throw new Error("Stored filament selection is invalid.")
  return { ...parsed.data, source: "admin" }
}

export async function resolveFilamentBulkConfig(scope: MedusaContainer): Promise<FilamentBulkConfig | null> {
  const { catalog } = await readFilamentBulkSelection(scope)
  const productIds = Object.keys(catalog)
  if (!productIds.length) return null
  return {
    productIds,
    variantProducts: new Map(Object.entries(catalog).flatMap(([product, variants]) =>
      variants.map(variant => [variant, product] as const))),
  }
}

type VariantRow = {
  variant_id: string
  product_id: string
}

// Use the native category tree (not text matches against titles/tags). Do not require stock:
// an admin can plan the promotion before stock arrives, and normal Medusa checkout checks stock.
async function validateEligibleFilaments(scope: MedusaContainer, catalog: FilamentCatalog) {
  const variants = Object.values(catalog).flat()
  if (!variants.length) return

  const connection = db(scope)
  const query = scope.resolve("query")
  const [{ rows }, { data }] = await Promise.all([
    connection.raw<{ rows: VariantRow[] }>(`
      with recursive filament_category(id) as (
        select id from product_category
        where handle = ? and is_active and not is_internal and deleted_at is null
        union
        select child.id from product_category child
        join filament_category parent on child.parent_category_id = parent.id
        where child.is_active and not child.is_internal and child.deleted_at is null
      )
      select v.id as variant_id, p.id as product_id
      from product_variant v join product p on p.id = v.product_id
      where v.id = any(?) and v.deleted_at is null and p.deleted_at is null
        and p.status = 'published' and p.discountable
        and exists (
          select 1 from product_category_product pc
          join filament_category fc on fc.id = pc.product_category_id
          where pc.product_id = p.id
        )
    `, ["filament", variants]),
    query.graph({ entity: "product_variant", fields: ["id", "preorder_variant.status"], filters: { id: variants } }),
  ])
  const nonPreorder = new Set(data.filter(variant => variant.preorder_variant?.status !== "enabled").map(variant => variant.id))
  const eligible = new Map(rows.filter(row => nonPreorder.has(row.variant_id))
    .map(row => [row.variant_id, row.product_id]))
  if (Object.entries(catalog).some(([product, ids]) => ids.some(id => eligible.get(id) !== product))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA,
      "Choose variants from their matching, published, discountable filament products. Enabled preorders are not eligible.")
  }
}

export async function saveFilamentBulkSelection(
  scope: MedusaContainer,
  input: SaveFilamentSelection,
  actor: string,
): Promise<FilamentSelection | null> {
  const current = await readFilamentBulkSelection(scope)
  if (input.revision !== current.revision || input.revision === MAX_REVISION) return null
  await validateEligibleFilaments(scope, input.catalog)

  const revision = input.revision + 1
  const updatedAt = new Date()
  const next = { revision, catalog: input.catalog, updated_by: actor, updated_at: updatedAt }
  const connection = db(scope)
  // Both first save and subsequent edits compare-and-swap in SQL. No racing admin
  // can overwrite another tab's save even if both observed the same revision.
  const rows = input.revision === 0
    ? await connection(TABLE).insert({ id: ACTIVE_SELECTION, ...next }).onConflict("id").ignore().returning("id")
    : await connection(TABLE).where({ id: ACTIVE_SELECTION, revision: input.revision }).update(next).returning("id")
  return rows.length === 1 ? { catalog: input.catalog, revision, source: "admin" } : null
}
