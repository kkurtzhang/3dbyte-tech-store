export type PromotionLine = {
  discount_total?: unknown
  adjustments?: readonly {
    code?: string | null
    amount?: unknown
    is_tax_inclusive?: boolean | null
  }[] | null
  tax_lines?: readonly { rate?: unknown }[] | null
}

export type PromotionSavingsRow = {
  key: "filament-5" | "filament-10" | "other"
  label: string
  amount: number
}

type PromotionSavingsInput = {
  currencyCode: string
  discountTotal: number
  items?: readonly PromotionLine[] | null
  subtotal?: number
  shipping?: number | null
  total?: number
  creditTotal?: number
}

const getAmount = (value: unknown): number => {
  if (typeof value === "object" && value !== null) {
    if ("numeric" in value) return getAmount(value.numeric)
    if ("value" in value) return getAmount(value.value)
    if ("raw" in value) return getAmount(value.raw)
    return 0
  }

  if (typeof value !== "number" && typeof value !== "string") return 0
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? amount : 0
}

const filamentTiers = [
  [5, "filament-5"],
  [10, "filament-10"],
] as const

// Use Medusa adjustments only; thresholds, offer configuration and coupon badges
// are not evidence that a price reduction was actually applied.
export function getPromotionSavingsRows({
  currencyCode,
  discountTotal,
  items,
  subtotal,
  shipping,
  total,
  creditTotal,
}: PromotionSavingsInput): PromotionSavingsRow[] {
  const precision = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
  }).resolvedOptions().maximumFractionDigits ?? 2
  const factor = 10 ** precision
  const minor = (amount: number) =>
    Math.round(Number((amount * factor).toPrecision(15)))
  let discountMinor = minor(getAmount(discountTotal))
  if (!discountMinor) return []

  // Round against the actual total, not a separately calculated payable total.
  // A one-minor-unit presentation adjustment handles half-cent discounts where
  // the displayed item, shipping and total amounts round in opposite directions.
  if (
    subtotal !== undefined && Number.isFinite(subtotal) &&
    total !== undefined && Number.isFinite(total)
  ) {
    const reconciled = minor(subtotal) + minor(shipping ?? 0) -
      minor(creditTotal ?? 0) - minor(total)
    if (reconciled > 0 && Math.abs(reconciled - discountMinor) <= 1) {
      discountMinor = reconciled
    }
  }

  const bulk = new Map<number, number>()
  for (const item of items ?? []) {
    const adjustments = (item.adjustments ?? []).filter(adj => getAmount(adj.amount) > 0)
    const taxRate = (item.tax_lines ?? []).reduce(
      (sum, line) => sum + getAmount(line.rate), 0,
    ) / 100
    const gross = (adj: typeof adjustments[number]) =>
      getAmount(adj.amount) * (adj.is_tax_inclusive ? 1 : 1 + taxRate)
    const lineGross = adjustments.reduce((sum, adj) => sum + gross(adj), 0)
    if (!lineGross) continue
    // The stored gross reduction is authoritative when available (e.g. after
    // order returns); adjustment proportions only identify which promo owns it.
    const authoritative = item.discount_total == null
      ? lineGross
      : getAmount(item.discount_total)
    for (const [tier] of filamentTiers) {
      const tierGross = adjustments.reduce((sum, adj) =>
        adj.code === `FILAMENT-MIX-${tier}` ? sum + gross(adj) : sum, 0)
      if (tierGross > 0) {
        bulk.set(tier, (bulk.get(tier) ?? 0) + authoritative * tierGross / lineGross)
      }
    }
  }

  let remaining = discountMinor
  const rows: PromotionSavingsRow[] = []
  for (const [tier, key] of filamentTiers) {
    const amount = Math.min(remaining, minor(bulk.get(tier) ?? 0))
    if (amount <= 0) continue
    rows.push({ key, label: `${tier}-roll bulk discount`, amount: amount / factor })
    remaining -= amount
  }
  if (remaining > 0) {
    rows.push({
      key: "other",
      label: rows.length ? "Other discounts" : "Discount",
      amount: remaining / factor,
    })
  }
  return rows
}
