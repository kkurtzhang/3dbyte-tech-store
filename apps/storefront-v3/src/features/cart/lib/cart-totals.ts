import { getPromotionSavingsRows, type PromotionLine } from "@3dbyte-tech-store/shared-utils"
import { isCustomerTaxInclusiveCurrency } from "@/lib/pricing/customer-pricing"

type CartTotalsSource = {
  items?: readonly PromotionLine[] | null
  discount_total?: number | null
  credit_line_total?: number | null
  original_item_total?: number | null
  original_shipping_total?: number | null
  item_subtotal?: number | null
  item_total?: number | null
  item_tax_total?: number | null
  subtotal?: number | null
  total?: number | null
  tax_total?: number | null
  shipping_subtotal?: number | null
  shipping_total?: number | null
  shipping_tax_total?: number | null
}

function finiteNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function sumFinite(...values: Array<number | null | undefined>) {
  const numbers = values.map(finiteNumber)
  return numbers.every((value): value is number => value !== null)
    ? numbers.reduce((total, value) => total + value, 0)
    : null
}

export function resolveCartShippingInclTax(cart: CartTotalsSource) {
  return (
    finiteNumber(cart.shipping_total) ??
    sumFinite(cart.shipping_subtotal, cart.shipping_tax_total) ??
    finiteNumber(cart.shipping_subtotal) ??
    0
  )
}

export function resolveCartItemsSubtotalInclTax(
  cart: CartTotalsSource | null | undefined,
  currencyCode: string
) {
  if (!cart) {
    return 0
  }

  if (!isCustomerTaxInclusiveCurrency(currencyCode)) {
    return (
      finiteNumber(cart.item_subtotal) ??
      finiteNumber(cart.subtotal) ??
      Math.max(0, (finiteNumber(cart.total) ?? 0) - resolveCartShippingInclTax(cart))
    )
  }

  return (
    finiteNumber(cart.item_total) ??
    sumFinite(cart.item_subtotal, cart.item_tax_total) ??
    Math.max(0, (finiteNumber(cart.total) ?? 0) - resolveCartShippingInclTax(cart))
  )
}

type CartPriceOptions = {
  shipping?: number | null
  total?: number
  // Cart totals are shown before delivery, even when returning from checkout.
  beforeShipping?: boolean
}

export function resolveCartPriceBreakdown(
  cart: CartTotalsSource | null | undefined,
  currencyCode: string,
  { shipping = null, total, beforeShipping = false }: CartPriceOptions = {},
) {
  const netSubtotal = resolveCartItemsSubtotalInclTax(cart, currencyCode)
  const chargedShipping = cart ? resolveCartShippingInclTax(cart) : 0
  const regularShipping = finiteNumber(cart?.original_shipping_total)
  const deliveryDiscount = regularShipping !== null
    ? Math.max(0, regularShipping - chargedShipping)
    : 0
  const discountTotal = Math.max(0, (finiteNumber(cart?.discount_total) ?? 0) -
    (beforeShipping ? deliveryDiscount : 0))
  const creditTotal = Math.max(0, finiteNumber(cart?.credit_line_total) ?? 0)
  const actualTotal = finiteNumber(cart?.total)
  const displayedTotal = total ?? (actualTotal !== null
    ? Math.max(0, actualTotal - (beforeShipping ? chargedShipping : 0))
    : netSubtotal)
  const displayedShipping = shipping !== null && !beforeShipping &&
    regularShipping !== null && shipping === chargedShipping
    ? Math.max(regularShipping, chargedShipping) : shipping
  const subtotal = discountTotal > 0 || creditTotal > 0
    ? (finiteNumber(cart?.original_item_total) ??
      Math.max(0, displayedTotal - (displayedShipping ?? 0) + discountTotal + creditTotal))
    : netSubtotal

  const discountRows = getPromotionSavingsRows({
    currencyCode,
    discountTotal,
    items: cart?.items,
    subtotal,
    shipping: displayedShipping,
    total: displayedTotal,
    creditTotal,
  })
  const bulkSavings = discountRows.reduce((sum, row) =>
    row.key !== "other" ? sum + row.amount : sum, 0)

  return {
    subtotal,
    discountRows,
    bulkSavings,
    shipping: displayedShipping,
    total: displayedTotal,
    creditTotal,
  }
}
