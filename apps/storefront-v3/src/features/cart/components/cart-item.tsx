"use client"

import { useMemo, useState } from "react"
import Image from "next/image"
import { Minus, Plus, Trash2, Bookmark, ImageOff } from "lucide-react"
import { useCart } from "@/context/cart-context"
import { useSavedItems } from "@/context/saved-items-context"
import { getCartItemVariantTitle } from "@/features/cart/lib/variant-display"
import { toCustomerPriceAmount } from "@/lib/pricing/customer-pricing"
import type { MedusaCartLineItem } from "@/lib/medusa/cart"
import type { MedusaCartLineItemWithPreorder } from "@/lib/medusa/types"
import { isPreorder } from "@/lib/util/is-preorder"
import { CartLinePrice } from "./cart-line-price"
import { resolveCartLineRegularUnitPrice } from "../lib/cart-line-pricing"

interface CartItemProps {
  item: MedusaCartLineItem
  currencyCode: string
  showSaveForLater?: boolean
  readOnly?: boolean
}

export function CartItem({
  item,
  currencyCode,
  showSaveForLater = true,
  readOnly = false,
}: CartItemProps) {
  const { updateItem, removeItem } = useCart()
  const { saveItem, isSaved } = useSavedItems()
  const [isUpdating, setIsUpdating] = useState(false)
  const itemIsSaved = isSaved(item.id)
  const preorderItem = item as MedusaCartLineItemWithPreorder
  const regularUnitPrice = resolveCartLineRegularUnitPrice(item, currencyCode)

  const handleUpdateQuantity = async (newQuantity: number) => {
    if (newQuantity < 1) return
    setIsUpdating(true)
    try {
      await updateItem(item.id, newQuantity)
    } finally {
      setIsUpdating(false)
    }
  }

  const handleRemove = async () => {
    setIsUpdating(true)
    try {
      await removeItem(item.id)
    } finally {
      setIsUpdating(false)
    }
  }

  const handleSaveForLater = () => {
    saveItem(item)
  }

  const formatPrice = (amount: number, currency: string) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency,
    }).format(amount)
  }

  const linePrice = useMemo(
    () => ({
      amount: item.unit_price,
      currency_code: currencyCode,
    }),
    [currencyCode, item.unit_price]
  )

  const lineTotal = useMemo(() => {
    if (typeof item.total === "number") {
      return item.total
    }

    if (typeof item.subtotal === "number") {
      return toCustomerPriceAmount(item.subtotal, currencyCode)
    }

    return toCustomerPriceAmount(linePrice.amount * item.quantity, currencyCode)
  }, [currencyCode, item.quantity, item.subtotal, item.total, linePrice.amount])

  const thumbnail =
    item.thumbnail ||
    item.product?.thumbnail ||
    item.variant?.product?.thumbnail ||
    item.variant?.product?.images?.[0]?.url ||
    null

  const variantTitle = useMemo(() => getCartItemVariantTitle(item), [item])

  return (
    <div className="flex gap-4 py-4">
      <div className="relative aspect-square h-20 w-20 min-w-[5rem] overflow-hidden rounded-sm border bg-secondary/20">
        {thumbnail ? (
          <Image
            src={thumbnail}
            alt={item.title}
            fill
            className="object-cover"
            sizes="80px"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-muted">
            <ImageOff className="h-8 w-8 text-muted-foreground/50" />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between">
        <div className="grid gap-1">
          <h4 className="line-clamp-2 text-sm font-medium leading-tight">
            {item.title}
          </h4>
          {variantTitle ? (
            <p className="text-xs text-muted-foreground">{variantTitle}</p>
          ) : null}
          {isPreorder(preorderItem.variant?.preorder_variant) && (
            <div className="space-y-0.5 text-xs text-primary">
              <p>
                Pre-order available on{" "}
                {new Date(preorderItem.variant!.preorder_variant!.available_date).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </p>
            </div>
          )}
          <CartLinePrice
            currencyCode={linePrice.currency_code}
            price={linePrice.amount}
            regularPrice={regularUnitPrice}
            className="text-muted-foreground"
          />
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
             {readOnly ? (
               <span className="rounded-sm border px-2 py-1 font-mono text-xs text-muted-foreground">
                 Qty {item.quantity}
               </span>
             ) : (
               <>
                 <div className="flex items-center rounded-sm border">
                    <button
                      type="button"
                      aria-label={`Decrease quantity of ${item.title}${variantTitle ? ` (${variantTitle})` : ""}`}
                      onClick={() => handleUpdateQuantity(item.quantity - 1)}
                      disabled={item.quantity <= 1 || isUpdating}
                      className="p-1 hover:bg-secondary disabled:opacity-50"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-8 text-center font-mono text-xs">
                      {isUpdating ? "..." : item.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase quantity of ${item.title}${variantTitle ? ` (${variantTitle})` : ""}`}
                      onClick={() => handleUpdateQuantity(item.quantity + 1)}
                      disabled={isUpdating}
                      className="p-1 hover:bg-secondary disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                 </div>

                 <button
                    type="button"
                      aria-label={`Remove ${item.title}${variantTitle ? ` (${variantTitle})` : ""}`}
                      onClick={handleRemove}
                    disabled={isUpdating}
                    className="text-muted-foreground hover:text-destructive transition-colors"
                >
                    <Trash2 className="h-4 w-4" />
                 </button>

                 {showSaveForLater && (
                   <button
                     onClick={handleSaveForLater}
                     disabled={itemIsSaved}
                     title={itemIsSaved ? "Already saved" : "Save for later"}
                     className="text-muted-foreground hover:text-primary transition-colors disabled:opacity-50"
                   >
                     <Bookmark className={`h-4 w-4 ${itemIsSaved ? "fill-current" : ""}`} />
                   </button>
                 )}
               </>
             )}
          </div>

          <div className="font-mono text-sm font-medium">
             {formatPrice(lineTotal, linePrice.currency_code)}
          </div>
        </div>
      </div>
    </div>
  )
}
