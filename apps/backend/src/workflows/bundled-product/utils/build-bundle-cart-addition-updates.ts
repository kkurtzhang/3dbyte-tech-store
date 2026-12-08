type CartLineItem = {
  id: string;
  quantity: number;
  variant_id?: string | null;
  metadata?: Record<string, unknown> | null;
};

type IncomingBundleLineItem = {
  variant_id: string;
  quantity: number;
  metadata?: Record<string, unknown> | null;
};

function getMetadataId(
  metadata: Record<string, unknown> | null | undefined,
  field: "bundle_key" | "bundle_id" | "bundle_item_id"
) {
  const value = metadata?.[field];
  return typeof value === "string" && value ? value : null;
}

function getBundleQuantity(
  item: CartLineItem,
  fallbackPerBundleQuantity: number
) {
  const metadataQuantity =
    typeof item.metadata?.bundle_quantity === "number" && item.metadata.bundle_quantity > 0
      ? item.metadata.bundle_quantity
      : null;

  if (metadataQuantity) {
    return metadataQuantity;
  }

  if (fallbackPerBundleQuantity > 0 && item.quantity % fallbackPerBundleQuantity === 0) {
    return item.quantity / fallbackPerBundleQuantity;
  }

  return 1;
}

export function buildBundleCartAdditionUpdates(
  existingItems: Array<CartLineItem | null> | null | undefined,
  incomingItems: IncomingBundleLineItem[]
) {
  const reference = incomingItems[0];
  const bundleKey = getMetadataId(reference?.metadata, "bundle_key");
  const bundleId = getMetadataId(reference?.metadata, "bundle_id");

  if (!reference || (!bundleKey && !bundleId)) {
    return null;
  }

  if (incomingItems.some(({ metadata }) =>
    getMetadataId(metadata, "bundle_key") !== bundleKey ||
    getMetadataId(metadata, "bundle_id") !== bundleId
  )) {
    return null;
  }

  const existing = (existingItems ?? []).filter(
    (item): item is CartLineItem => item !== null
  );
  const exact = bundleKey
    ? existing.filter(({ metadata }) =>
        getMetadataId(metadata, "bundle_key") === bundleKey &&
        getMetadataId(metadata, "bundle_id") === bundleId
      )
    : [];
  // Never borrow a component from a different keyed configuration. An old
  // unkeyed group is usable only when it unambiguously matches the whole kit.
  const candidates = exact.length ? exact : bundleId
    ? existing.filter(({ metadata }) =>
        !getMetadataId(metadata, "bundle_key") &&
        getMetadataId(metadata, "bundle_id") === bundleId
      )
    : [];
  if (candidates.length !== incomingItems.length) {
    return null;
  }

  const matchedItems: CartLineItem[] = [];
  const matchedIds = new Set<string>();
  const incomingBundleQuantity =
    typeof reference.metadata?.bundle_quantity === "number"
      ? reference.metadata.bundle_quantity
      : 1;
  if (!(incomingBundleQuantity > 0)) return null;

  let currentBundleQuantity: number | undefined;
  for (const incoming of incomingItems) {
    const slot = getMetadataId(incoming.metadata, "bundle_item_id");
    const matches = candidates.filter(({ variant_id, metadata }) =>
      variant_id === incoming.variant_id &&
      (!slot || getMetadataId(metadata, "bundle_item_id") === slot)
    );
    if (matches.length !== 1 || matchedIds.has(matches[0].id)) {
      return null;
    }

    const matched = matches[0];
    const perBundleQuantity = typeof incoming.metadata?.bundle_item_quantity === "number"
      ? incoming.metadata.bundle_item_quantity
      : incoming.quantity / incomingBundleQuantity;
    const bundleQuantity = getBundleQuantity(matched, perBundleQuantity);
    if (!(perBundleQuantity > 0) ||
        matched.quantity !== bundleQuantity * perBundleQuantity ||
        (currentBundleQuantity !== undefined && currentBundleQuantity !== bundleQuantity)) {
      return null;
    }

    currentBundleQuantity = bundleQuantity;
    matchedItems.push(matched);
    matchedIds.add(matched.id);
  }

  if (currentBundleQuantity === undefined) return null;
  const nextBundleQuantity = currentBundleQuantity + incomingBundleQuantity;

  return incomingItems.map<{
    selector: { id: string };
    data: { quantity: number; metadata: Record<string, unknown> };
  }>((incomingItem, index) => {
    const existingItem = matchedItems[index];

    return {
      selector: {
        id: existingItem.id,
      },
      data: {
        quantity: existingItem.quantity + incomingItem.quantity,
        metadata: {
          ...(existingItem.metadata ?? {}),
          ...(incomingItem.metadata ?? {}),
          bundle_quantity: nextBundleQuantity,
        },
      },
    };
  });
}
