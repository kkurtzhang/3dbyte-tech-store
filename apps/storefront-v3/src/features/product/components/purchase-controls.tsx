import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import type { WishlistItem } from "@/lib/wishlist/types"
import { ProductWishlistButton } from "./product-wishlist-button"

interface PurchaseControlsProps {
  quantitySelector: ReactNode
  wishlistItem?: WishlistItem
  disabled: boolean
  onAdd: () => void
  children: string
}

export function PurchaseControls({
  quantitySelector,
  wishlistItem,
  disabled,
  onAdd,
  children,
}: PurchaseControlsProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 xl:grid-cols-[auto_minmax(0,1fr)_auto]">
      {quantitySelector}
      <Button
        type="button"
        size="lg"
        className="col-span-full row-start-2 h-auto min-h-14 min-w-0 scroll-mt-20 whitespace-normal px-3 font-mono text-base uppercase tracking-widest sm:text-lg xl:col-auto xl:row-auto"
        disabled={disabled}
        onClick={onAdd}
      >
        {children}
      </Button>
      {wishlistItem && <ProductWishlistButton item={wishlistItem} />}
    </div>
  )
}
