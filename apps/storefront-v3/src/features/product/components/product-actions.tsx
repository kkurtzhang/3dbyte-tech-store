"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useCart } from "@/context/cart-context"
import { useToast } from "@/lib/hooks/use-toast"
import { NotifyMeButton } from "./notify-me-button"
import { ProductWishlistButton } from "./product-wishlist-button"
import { ProductShippingEstimate } from "./product-shipping-estimate"
import { SizeGuideButton, shouldShowSizeGuide } from "@/components/ui/size-guide"
import { PaymentMethodSupport } from "@/components/ui/payment-method-support"
import { usePathname } from "next/navigation"
import { formatCustomerPrice } from "@/lib/pricing/customer-pricing"
import { SocialShare } from "./social-share"
import { StockStatusBadge, getStockStatus } from "@/components/ui/stock-status-badge"
import { PriceDisplay } from "@/components/ui/price-display"
import type { BundleProduct } from "@/lib/medusa/bundles"
import type { MedusaProduct, MedusaProductVariant, MedusaProductVariantWithPreorder } from "@/lib/medusa/types"
import { isPreorder } from "@/lib/util/is-preorder"
import { getVariantPriceDisplay, resolvePreorderPrice } from "@/lib/util/preorder-pricing"
import { getRenderableOptions } from "@/features/product/lib/bundle-pricing"
import { BundleProductActions } from "./bundle-product-actions"
import { AvailableInBundles } from "./available-in-bundles"
import { getVariantOptionsMap } from "../lib/product-variants"
import { FilamentOfferPanel } from "@/features/filament/components/filament-offer-panel"
import type { FilamentMixCatalogue } from "@/features/filament/lib/mix-catalogue"

interface ProductActionsProps {
  product: MedusaProduct
  selectedVariant: MedusaProductVariant | undefined
  onVariantChange: (variant: MedusaProductVariant | undefined) => void
  options: Record<string, string>
  setOptions: (options: Record<string, string>) => void
  disabled?: boolean
  bundleProduct?: BundleProduct | null
  availableInBundles?: BundleProduct[]
  filamentCatalogue?: FilamentMixCatalogue | null
}

export function ProductActions({
  product,
  selectedVariant,
  onVariantChange,
  options,
  setOptions,
  disabled,
  bundleProduct,
  availableInBundles = [],
  filamentCatalogue,
}: ProductActionsProps) {
  const { addItem } = useCart()
  const { toast } = useToast()
  const [isAdding, setIsAdding] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const pathname = usePathname()
  const renderableOptions = useMemo(() => getRenderableOptions(product), [product])
  const resolvedVariant = selectedVariant

  const updateOption = (optionId: string, value: string) => {
    const newOptions = { ...options, [optionId]: value }
    setOptions(newOptions)

    const matches = product.variants?.filter((variant) => {
      const variantOptions = getVariantOptionsMap(variant)
      return renderableOptions.every(
        ({ id }) => Boolean(newOptions[id]) && variantOptions[id] === newOptions[id]
      )
    })
    onVariantChange(matches?.length === 1 ? matches[0] : undefined)
  }

  const handleAddToCart = async () => {
    if (!resolvedVariant?.id || isOutOfStock || disabled || isAdding) return

    setIsAdding(true)
    try {
      await addItem(resolvedVariant.id, quantity)
      toast({
        title: "Added to cart",
        description: `${product.title} has been added to your cart.`,
      })
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Unable to add to cart",
        description: "Unable to add this item to your cart. Please try again.",
      })
    } finally {
      setIsAdding(false)
    }
  }

  // Calculate price and sale info for PriceDisplay
  const priceInfo = useMemo(() => {
    return getVariantPriceDisplay(resolvedVariant)
  }, [resolvedVariant])

  // Extract handle from pathname or use product.id
  const productHandle = pathname?.split("/").pop() || product.id || ""
  const wishlistItem = {
    id: product.id,
    handle: product.handle || productHandle,
    title: product.title,
    thumbnail: product.thumbnail || "",
    price: {
      amount: priceInfo?.price.amount ?? 0,
      currency_code: (priceInfo?.price.currency_code ?? "aud").toUpperCase(),
    },
    variantId: resolvedVariant?.id,
  }

  // Check if we should show size guide
  const sizeGuideInfo = shouldShowSizeGuide(product)

  // Get stock status for out-of-stock check
  const stockStatus = getStockStatus(resolvedVariant)
  const isOutOfStock = stockStatus.status === "out-of-stock"
  const preorderVariant = resolvedVariant as MedusaProductVariantWithPreorder | undefined
  const isPreorderVariant = isPreorder(preorderVariant?.preorder_variant)
  const preorderPrice = resolvePreorderPrice(preorderVariant, priceInfo?.price.currency_code)
  const preorderAvailableDate = preorderVariant?.preorder_variant?.available_date
    ? new Intl.DateTimeFormat("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(new Date(preorderVariant.preorder_variant.available_date))
    : null
  const formatPrice = (amount: number, currency: string) =>
    formatCustomerPrice(amount, currency)

  if (bundleProduct) {
    return <BundleProductActions product={product} bundleProduct={bundleProduct} />
  }

  const quantitySelector = (
    <div className="flex h-14 min-w-[132px] items-stretch overflow-hidden rounded-sm border bg-background">
      <button
        type="button"
        className="flex h-full w-12 items-center justify-center text-sm transition-colors hover:bg-secondary disabled:opacity-50"
        aria-label="Decrease quantity"
        disabled={quantity <= 1 || isAdding}
        onClick={() => setQuantity((current) => Math.max(1, current - 1))}
      >
        -
      </button>
      <span className="flex flex-1 items-center justify-center border-x font-mono text-sm">
        {quantity}
      </span>
      <button
        type="button"
        className="flex h-full w-12 items-center justify-center text-sm transition-colors hover:bg-secondary disabled:opacity-50"
        aria-label="Increase quantity"
        disabled={isAdding}
        onClick={() => setQuantity((current) => current + 1)}
      >
        +
      </button>
    </div>
  )

  return (
    <div className="flex flex-col gap-8">
      {/* Price Display */}
      <div className="border-b pb-6">
        <div className="space-y-4" data-testid="product-identity">
          <div className="min-w-0" data-testid="product-title-row">
            <h1 className="mb-2 text-3xl font-bold tracking-tight">{product.title}</h1>
            {resolvedVariant?.sku && (
              <p className="text-xs font-mono uppercase tracking-[0.18em] text-muted-foreground">
                SKU {resolvedVariant.sku}
              </p>
            )}
          </div>
          <div className="pt-1">
            <SocialShare
              productTitle={product.title}
              productDescription={product.description || undefined}
              productImage={product.thumbnail || undefined}
              variant="compact"
            />
          </div>
        </div>
        <div className="mt-4 flex items-start gap-3 flex-wrap">
          {isPreorderVariant && preorderPrice ? (
            <div className="space-y-3">
              <PriceDisplay price={preorderPrice} label="Pre-order price" size="lg" />
              {priceInfo && (priceInfo.originalPrice || priceInfo.price.amount !== preorderPrice.amount) && (
                <div className="space-y-1">
                  <span className="block font-mono text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
                    Regular price
                  </span>
                  <span className="font-mono text-sm text-muted-foreground line-through">
                    {formatPrice(
                      priceInfo.originalPrice ?? priceInfo.price.amount,
                      priceInfo.price.currency_code
                    )}
                  </span>
                </div>
              )}
            </div>
          ) : (
            priceInfo && (
              <PriceDisplay
                price={priceInfo.price}
                originalPrice={priceInfo.originalPrice}
                discountPercentage={priceInfo.discountPercentage}
                label={priceInfo.label}
                size="lg"
              />
            )
          )}
          <StockStatusBadge variant={resolvedVariant} />
        </div>
        {isPreorderVariant && preorderAvailableDate && (
          <p className="mt-3 text-sm text-muted-foreground">
            Available on <span className="font-medium text-primary">{preorderAvailableDate}</span>
          </p>
        )}
        {product.description && (
          <p className="mt-4 text-muted-foreground leading-relaxed">{product.description}</p>
        )}
      </div>

      <AvailableInBundles
        bundles={availableInBundles}
        product={product}
        selectedVariant={selectedVariant}
      />

      {/* Eligibility follows the currently selected variant; regular purchasing stays unchanged. */}
      {filamentCatalogue && !disabled && (
        <FilamentOfferPanel
          catalogue={filamentCatalogue}
          context="product"
          selectedVariantId={resolvedVariant?.id}
          featuredProductId={product.id}
        />
      )}

      {/* Options Selection */}
      <div className="space-y-6">
        {renderableOptions.map((option) => (
          <div key={option.id} className="space-y-3">
            <span className="text-sm font-mono font-bold uppercase tracking-wider text-muted-foreground">
              {option.title}
            </span>
            <div className="flex flex-wrap gap-2">
              {option.values?.map((value) => {
                 const isSelected = options[option.id] === value.value
                 return (
                    <button
                        key={value.value}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => updateOption(option.id, value.value)}
                        className={cn(
                            "px-4 py-2 text-sm border rounded-sm font-mono transition-all",
                            isSelected
                                ? "bg-primary text-primary-foreground border-primary ring-1 ring-primary/50"
                                : "bg-background hover:border-cyan-500/50 hover:text-cyan-500 hover:bg-cyan-500/5"
                        )}
                    >
                        {value.value}
                    </button>
                 )
              })}
            </div>
          </div>
        ))}

        {/* Size Guide Button - Only show for apparel/products with sizes */}
        {sizeGuideInfo.shouldShow && (
          <div className="pt-2">
            <SizeGuideButton 
              category={sizeGuideInfo.category} 
              productType={sizeGuideInfo.productType}
            />
          </div>
        )}
      </div>

      {/* Add to Cart / Notify Me */}
      <div className="pt-6 border-t">
        {!resolvedVariant && Boolean(product.variants?.length) && (
          <div className="mb-3 space-y-2">
            <p className="text-sm text-muted-foreground" role="status">
              This selection is unavailable. Choose an available option.
            </p>
            {renderableOptions.length === 0 && product.variants?.length === 1 && (
              <Button type="button" variant="outline" onClick={() => onVariantChange(product.variants?.[0])}>
                Choose available option
              </Button>
            )}
          </div>
        )}
        {resolvedVariant && isOutOfStock ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <NotifyMeButton
              productId={product.id}
              productHandle={productHandle}
              productTitle={product.title}
              variantId={resolvedVariant?.id}
              variantTitle={resolvedVariant?.title || undefined}
            />

            <ProductWishlistButton item={wishlistItem} />
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <div className="flex items-stretch gap-3">
              {quantitySelector}
              <Button
                  size="lg"
                  className="flex-1 font-mono text-lg h-14 uppercase tracking-widest"
                  disabled={!resolvedVariant || disabled || isAdding}
                  onClick={handleAddToCart}
              >
                {isAdding
                  ? "Adding..."
                  : resolvedVariant
                    ? isPreorderVariant
                      ? "Pre-order now"
                      : "Add to Cart"
                    : "Select Options"}
              </Button>
            </div>

            {resolvedVariant && <ProductWishlistButton item={wishlistItem} />}
          </div>
        )}

        <PaymentMethodSupport
          compact
          label="Secure checkout with Stripe"
          className="mt-4"
        />
      </div>

      {resolvedVariant && <ProductShippingEstimate variantId={resolvedVariant.id} />}
    </div>
  )
}
