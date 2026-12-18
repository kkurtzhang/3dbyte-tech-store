export type FilamentCatalogue = Record<string, string[]>;

export type FilamentBulkConfig = {
  catalog: FilamentCatalogue;
  revision: number;
  source: "environment" | "admin";
};

export type FilamentCategoryNode = {
  id: string;
  handle: string;
  parent_category_id: string | null;
  is_active: boolean;
  is_internal: boolean;
};

export function eligibleCategoryIds(categories: readonly FilamentCategoryNode[]): string[] {
  const visible = categories.filter((category) => category.is_active && !category.is_internal);
  const root = visible.find((category) => category.handle === "filament");
  if (!root) return [];

  const queue = [root.id];
  const visited = new Set(queue);
  const childrenByParent = new Map<string, string[]>();

  for (const { id, parent_category_id } of visible) {
    if (!parent_category_id) continue;
    const children = childrenByParent.get(parent_category_id) ?? [];
    children.push(id);
    childrenByParent.set(parent_category_id, children);
  }

  for (const id of queue) {
    for (const child of childrenByParent.get(id) ?? []) {
      if (!visited.has(child)) {
        visited.add(child);
        queue.push(child);
      }
    }
  }
  return queue;
}

export function catalogueSize(catalogue: FilamentCatalogue): number {
  return Object.values(catalogue).reduce((total, variants) => total + variants.length, 0);
}

export function catalogueLimitError(catalogue: FilamentCatalogue): string | undefined {
  if (Object.keys(catalogue).length > 100) return "Select at most 100 products.";
  if (Object.values(catalogue).some((variants) => variants.length > 100)) {
    return "Select at most 100 variants per product.";
  }
  if (catalogueSize(catalogue) > 500) return "Select at most 500 variants in total.";
}

export function sameSelection(left: FilamentCatalogue, right: FilamentCatalogue): boolean {
  return Object.keys(left).length === Object.keys(right).length &&
    Object.entries(left).every(([productId, variants]) => {
      const other = right[productId];
      if (!other || variants.length !== other.length) return false;
      const ids = new Set(other);
      return variants.every((id) => ids.has(id));
    });
}

function withVariantSelection(
  catalogue: FilamentCatalogue,
  productId: string,
  selected: ReadonlySet<string>,
): FilamentCatalogue {
  const next = { ...catalogue };
  if (selected.size) {
    next[productId] = [...selected].sort();
  } else {
    delete next[productId];
  }
  return next;
}

export function mergeVariantSelection(
  catalogue: FilamentCatalogue,
  productId: string,
  variantIds: readonly string[],
): FilamentCatalogue {
  return withVariantSelection(catalogue, productId, new Set([
    ...(catalogue[productId] ?? []),
    ...variantIds,
  ]));
}

export function updateVariantSelection(
  catalogue: FilamentCatalogue,
  productId: string,
  variantId: string,
  selected: boolean,
): FilamentCatalogue {
  if (selected) return mergeVariantSelection(catalogue, productId, [variantId]);
  const variants = new Set(catalogue[productId] ?? []);
  variants.delete(variantId);
  return withVariantSelection(catalogue, productId, variants);
}

export function removeEligibleProduct(catalogue: FilamentCatalogue, productId: string): FilamentCatalogue {
  return withVariantSelection(catalogue, productId, new Set());
}

export function responseStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object" || !("status" in error)) return;
  return typeof error.status === "number" ? error.status : undefined;
}
