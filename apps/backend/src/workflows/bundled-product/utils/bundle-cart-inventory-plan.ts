type InventoryLine = {
  id: string;
  variant_id?: string | null;
  quantity: number;
};

type QuantityUpdate = {
  selector: { id: string };
  data: { quantity: number };
};

/**
 * One component SKU can appear in multiple kits or as a standalone line.
 * Check its projected cart quantity rather than checking those lines separately.
 */
export function planBundleCartInventory(
  items: InventoryLine[] = [],
  updates: QuantityUpdate[] = [],
) {
  const quantities = new Map(
    updates.map(({ selector, data }) => [selector.id, data.quantity]),
  );
  const affected = new Set(
    items
      .filter(({ id }) => quantities.has(id))
      .map(({ variant_id }) => variant_id),
  );
  const totals = new Map<string, number>();

  for (const { id, variant_id, quantity } of items) {
    if (variant_id && affected.has(variant_id)) {
      totals.set(
        variant_id,
        (totals.get(variant_id) ?? 0) + (quantities.get(id) ?? quantity),
      );
    }
  }

  return Array.from(totals, ([variant_id, quantity]) => ({
    variant_id,
    quantity,
  }));
}
