import { eligibleCategoryIds } from "../../lib/filament-bulk-selection";
import { sdk } from "../../lib/sdk";
import type { FilamentRateConfig, FilamentRates } from "../../lib/filament-bulk-rates";
import type { FilamentBulkConfig, FilamentCategoryNode } from "../../lib/filament-bulk-selection";

const ratesPath = "/admin/filament-bulk/rates";
export const ratesQuery = ["filament-bulk-rates"] as const;

export const getFilamentRates = () =>
  sdk.client.fetch<FilamentRateConfig>(ratesPath, { cache: "no-store" });

export const saveFilamentRates = (input: { rates: FilamentRates; expected: FilamentRates }) =>
  sdk.client.fetch<FilamentRateConfig>(ratesPath, { method: "POST", body: input });

const configPath = "/admin/filament-bulk/config";
export const filamentCategoryQuery = ["filament-bulk-active-filament-category"] as const;
export const configQuery = ["filament-bulk-config"] as const;

export const getFilamentConfig = () =>
  sdk.client.fetch<FilamentBulkConfig>(configPath, { cache: "no-store" });

export const saveFilamentConfig = (input: Pick<FilamentBulkConfig, "catalog" | "revision">) =>
  sdk.client.fetch<FilamentBulkConfig>(configPath, { method: "POST", body: input });

export const searchPageSize = 15;
export const variantPageSize = 50;

export async function getFilamentCategoryIds() {
  // Use real product taxonomy; title matching alone would admit non-filament accessories.
  const categories: FilamentCategoryNode[] = [];
  const limit = 100;
  for (let offset = 0; offset < 1_000; offset += limit) {
    const page = await sdk.admin.productCategory.list({
      is_active: true,
      is_internal: false,
      fields: "id,handle,parent_category_id,is_active,is_internal",
      order: "id",
      limit,
      offset,
    });
    categories.push(...page.product_categories);
    if (offset + page.product_categories.length >= page.count) return eligibleCategoryIds(categories);
    if (!page.product_categories.length) throw new Error("Incomplete category list");
  }
  throw new Error("Category list exceeds directory limit");
}

export const searchFilamentProducts = async (categoryIds: string[], search: string, offset: number) => {
  if (!categoryIds.length) return { products: [], count: 0 };
  return sdk.admin.product.list({
    category_id: categoryIds,
    status: ["published"],
    fields: "id,title,discountable",
    q: search || undefined,
    order: "title",
    limit: searchPageSize,
    offset,
  });
};

export const getSelectedProductLabels = async (ids: string[]) => {
  if (!ids.length) return [];
  const products = await sdk.admin.product.list({
    id: ids,
    fields: "id,title,discountable,status,categories.id",
    limit: 100,
  });
  return products.products;
};

export type VariantOption = {
  id: string;
  title: string;
  sku: string | null;
  preorder_variant?: { status?: string } | { status?: string }[] | null;
};

export function isEligibleVariant(variant: VariantOption): boolean {
  const preorder = variant.preorder_variant;
  return !(Array.isArray(preorder) ? preorder : [preorder]).some((entry) => entry?.status === "enabled");
}

export const getFilamentVariants = (productId: string, offset: number) =>
  sdk.client.fetch<{ variants: VariantOption[]; count: number }>(
    `/admin/products/${encodeURIComponent(productId)}/variants`,
    { query: {
      fields: "id,title,sku,preorder_variant.status",
      order: "id",
      limit: variantPageSize,
      offset,
    } },
  );

export async function getAllEligibleVariants(productId: string) {
  const eligible: string[] = [];
  for (let offset = 0; offset < 500; offset += variantPageSize) {
    const page = await getFilamentVariants(productId, offset);
    eligible.push(...page.variants.filter(isEligibleVariant).map((variant) => variant.id));
    if (eligible.length > 100) throw new Error("This product has more than 100 eligible variants.");
    if (offset + page.variants.length >= page.count) return eligible;
    if (!page.variants.length) throw new Error("The variant list could not be loaded.");
  }
  throw new Error("The variant list is too large. Choose individual variants instead.");
}
