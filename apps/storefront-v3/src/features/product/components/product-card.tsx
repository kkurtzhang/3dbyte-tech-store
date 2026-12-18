"use client"

import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { Badge } from "@/components/ui/badge"
import { Flame } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatCustomerPrice } from "@/lib/pricing/customer-pricing"
import { getProductPath } from "@/lib/medusa/bundles"
import { normalizeOptimizableImageUrl } from "@/lib/images/optimizable-url"
import { QuickViewButton } from "./quick-view-button"
import { QuickViewDialog } from "./quick-view-dialog"
import type { QuickViewProductPreview } from "../lib/quick-view-product"

export interface ProductCardProps {
  id: string
  handle: string
  title: string
  thumbnail: string
  price: {
    amount: number
    currency_code: string
  }
  originalPrice?: number
  discountPercentage?: number
  isBundle?: boolean
  isPreorder?: boolean
  preorderAvailableDate?: string
  bundleItemCount?: number
  bundleItemTitles?: string[]
  availableInBundlesCount?: number
  specs?: {
    label: string
    value: string
  }[]
  sourceHref?: string
  sourceLabel?: string
  inventoryQuantity?: number
  inStock?: boolean
  filamentMixEligible?: boolean
}

export function ProductCard({
  id,
  handle,
  title,
  thumbnail,
  price,
  originalPrice,
  discountPercentage,
  isBundle = false,
  isPreorder = false,
  preorderAvailableDate,
  bundleItemCount = 0,
  bundleItemTitles = [],
  availableInBundlesCount = 0,
  specs,
  sourceHref,
  sourceLabel,
  inventoryQuantity,
  inStock,
  filamentMixEligible = false,
}: ProductCardProps) {
  const [quickViewOpen, setQuickViewOpen] = useState(false)
  const basePath = getProductPath(handle, isBundle)
  const displayThumbnail = normalizeOptimizableImageUrl(thumbnail)
  const productHref =
    sourceHref && sourceLabel
      ? `${basePath}?from=${encodeURIComponent(sourceHref)}&fromLabel=${encodeURIComponent(sourceLabel)}`
      : basePath
  const quickViewProductPreview: QuickViewProductPreview = {
    id,
    handle,
    title,
    thumbnail: displayThumbnail,
    price,
    originalPrice,
    inventoryQuantity,
    inStock,
    isBundle,
    isPreorder,
    preorderAvailableDate,
    bundleItemCount,
    bundleItemTitles,
  }

  const formatPrice = (amount: number, currency: string) => {
    return formatCustomerPrice(amount, currency)
  }

  const hasDiscount = discountPercentage && discountPercentage > 0
  const isHotDeal = discountPercentage && discountPercentage >= 30

  // "Lab" Aesthetic: Clean borders, mono fonts for data
  return (
    <div
      className={cn(
        "group relative flex flex-col overflow-hidden border bg-card transition-colors hover:border-primary/50",
        isBundle && "border-dashed bg-secondary/10"
      )}
    >
      <Link href={productHref} className="relative aspect-square overflow-hidden bg-secondary/20">
        {displayThumbnail ? (
          <Image
            src={displayThumbnail}
            alt={title}
            fill
            className="object-cover transition-transform duration-300 group-hover:scale-105"
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center font-mono text-xs text-muted-foreground">
            NO_IMAGE
          </div>
        )}

        {/* Discount Badge */}
        {hasDiscount && (
          <div className="absolute left-2 top-2 flex flex-col gap-1">
            <Badge 
              className={cn(
                "flex items-center gap-1 font-mono text-xs",
                isHotDeal 
                  ? "bg-red-500 hover:bg-red-600" 
                  : "bg-primary hover:bg-primary/90"
              )}
            >
              {isHotDeal && <Flame className="h-3 w-3" />}
              -{Math.round(discountPercentage)}%
            </Badge>
          </div>
        )}

        {(isPreorder || isBundle || availableInBundlesCount > 0) && (
          <div className="absolute right-2 top-2 flex flex-col items-end gap-1">
            {isPreorder && (
              <Badge
                variant="secondary"
                className="border-primary/30 bg-primary/90 font-mono text-[10px] uppercase tracking-wider text-primary-foreground"
              >
                Pre-order
              </Badge>
            )}
            {isBundle && (
              <Badge
                variant="secondary"
                className="font-mono text-[10px] uppercase tracking-wider"
              >
                Bundle
              </Badge>
            )}
            {!isBundle && availableInBundlesCount > 0 && (
              <Badge variant="secondary" className="font-mono text-[10px]">
                In {availableInBundlesCount} bundle{availableInBundlesCount === 1 ? "" : "s"}
              </Badge>
            )}
          </div>
        )}

        {/* Quick Spec Badge Overlay (Visible on Hover/Always on Mobile) */}
        {specs && specs.length > 0 && (
          <div className="absolute bottom-2 left-2 flex gap-1">
             <span className="bg-background/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground border shadow-sm">
                {specs[0].value}
             </span>
          </div>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        <div className="mb-2">
          <Link href={productHref} className="line-clamp-2 text-sm font-medium leading-tight group-hover:text-primary transition-colors">
            {title}
          </Link>
          {filamentMixEligible && !isBundle && !isPreorder && (
            <Badge variant="outline" className="mt-2 border-primary/30 bg-primary/10 text-foreground">
              Mix &amp; Match
            </Badge>
          )}
          {!isBundle && availableInBundlesCount > 0 && (
            <p className="mt-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Available in {availableInBundlesCount} bundle{availableInBundlesCount === 1 ? "" : "s"}
            </p>
          )}
        </div>

        <div className="mt-auto flex items-center justify-between">
          <div className="flex flex-col">
            {hasDiscount && originalPrice ? (
              <>
                <span className="font-mono text-sm font-bold tracking-tight text-red-500">
                  {formatPrice(price.amount, price.currency_code)}
                </span>
                <span className="font-mono text-xs text-muted-foreground line-through">
                  {formatPrice(originalPrice, price.currency_code)}
                </span>
              </>
            ) : (
              <span className="font-mono text-sm font-bold tracking-tight text-foreground">
                {formatPrice(price.amount, price.currency_code)}
              </span>
            )}
          </div>
          <div className="flex gap-1">
            <QuickViewButton onClick={() => setQuickViewOpen(true)} />
          </div>
        </div>
      </div>

      <QuickViewDialog
        handle={handle}
        open={quickViewOpen}
        onOpenChange={setQuickViewOpen}
        productPreview={quickViewProductPreview}
        sourceHref={sourceHref}
        sourceLabel={sourceLabel}
      />
    </div>
  )
}
