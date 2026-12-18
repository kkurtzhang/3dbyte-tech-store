import {
  resolveCartPriceBreakdown,
  resolveCartShippingInclTax,
} from "@/features/cart/lib/cart-totals"
import type { MedusaCart } from "@/lib/medusa/cart"
import {
  isCustomerTaxInclusiveCurrency,
  toCustomerPriceAmount,
} from "@/lib/pricing/customer-pricing"

export function resolveCheckoutPricing(
  cart: MedusaCart,
  currencyCode: string,
  estimatedShippingTotal?: number | null,
) {
  const hasShippingMethod =
    Array.isArray(cart.shipping_methods) && cart.shipping_methods.length > 0
  const hasShippingAddress = Boolean(cart.shipping_address)
  const hasTax = (hasShippingMethod || hasShippingAddress) && typeof cart.tax_total === "number"
  const shipping = hasShippingMethod && (
    typeof cart.shipping_total === "number" ||
    typeof cart.shipping_subtotal === "number" ||
    typeof cart.shipping_tax_total === "number"
  )
    ? resolveCartShippingInclTax(cart)
    : !hasShippingMethod ? (estimatedShippingTotal ?? null) : null
  const baseTotal = hasTax || !isCustomerTaxInclusiveCurrency(currencyCode)
    ? cart.total || 0
    : toCustomerPriceAmount(cart.total || 0, currencyCode)
  const total = baseTotal + (hasShippingMethod ? 0 : (estimatedShippingTotal ?? 0))

  return {
    ...resolveCartPriceBreakdown(cart, currencyCode, { shipping, total }),
    taxTotal: hasTax ? cart.tax_total ?? 0 : 0,
  }
}
