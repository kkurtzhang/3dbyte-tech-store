"use client"

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react"
import {
  ensureCartPricingContext,
  getCart,
  addToCart,
  addPromotionCode,
  updateLineItem,
  deleteLineItem,
  addBundleToCart,
  removeBundleFromCart,
  removePromotionCode,
  updateBundleInCart,
  type BundleCartSelection,
} from "@/lib/medusa/cart"
import { reviewCartAction } from "@/app/actions/review-cart"
import { createShoppingCartAction } from "@/app/actions/cart"
import { addFilamentMixAction } from "@/app/actions/filament-mix"
import { getPricingContextAction } from "@/app/actions/regions"
import type { MedusaCart } from "@/lib/medusa/cart"

export const CART_STORAGE_KEY = "_medusa_cart_id"
const CART_COOKIE = "_medusa_cart_id"
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

interface CartContextType {
  cart: MedusaCart | null
  isLoading: boolean
  addFilamentMix: (items: { variant_id: string; quantity: number }[]) => Promise<void>
  addItem: (variantId: string, quantity: number) => Promise<void>
  addBundle: (
    bundleId: string,
    quantity: number,
    items: BundleCartSelection[]
  ) => Promise<void>
  updateItem: (lineItemId: string, quantity: number) => Promise<void>
  removeItem: (lineItemId: string) => Promise<void>
  removeBundle: (bundleId: string) => Promise<void>
  updateBundle: (bundleId: string, quantity: number) => Promise<void>
  applyPromotion: (promoCode: string) => Promise<void>
  removePromotion: (promoCode: string) => Promise<void>
  refreshCart: () => Promise<void>
  clearCart: () => void
}

const CartContext = createContext<CartContextType | undefined>(undefined)

export function CartProvider({ children, reviewMode = false }: { children: ReactNode; reviewMode?: boolean }) {
  const [cart, setCart] = useState<MedusaCart | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const getCartId = (): string | null => {
    if (typeof window === "undefined") return null
    return localStorage.getItem(CART_STORAGE_KEY)
  }

  const setCartId = (cartId: string): void => {
    if (typeof window === "undefined") return
    localStorage.setItem(CART_STORAGE_KEY, cartId)
    if (!reviewMode) document.cookie = `${CART_COOKIE}=${encodeURIComponent(cartId)}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`
  }

  const clearCartId = (): void => {
    if (typeof window === "undefined") return
    localStorage.removeItem(CART_STORAGE_KEY)
    if (!reviewMode) document.cookie = `${CART_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
  }

  const refreshCart = async () => {
    try {
      if (reviewMode) {
        const reviewed = await reviewCartAction({ op: "read" })
        setCart(reviewed)
        if (reviewed) setCartId(reviewed.id)
        return
      }
      const cartId = getCartId()
      if (!cartId) {
        setCart(null)
        return
      }

      const cartData = await getCart(cartId)
      setCart(cartData)
    } catch (error) {
      console.error("Failed to refresh cart", error)
      // A temporary read failure must not orphan a saved cart or start a replacement.
    } finally {
      setIsLoading(false)
    }
  }

  const clearCart = (): void => {
    clearCartId()
    setCart(null)
    setIsLoading(false)
  }

  useEffect(() => {
    const cartId = getCartId()
    if (cartId) {
      if (!reviewMode) document.cookie = `${CART_COOKIE}=${encodeURIComponent(cartId)}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`
    }
    refreshCart()
  }, [])

  const ensureCart = async (): Promise<string> => {
    if (reviewMode) {
      const reviewed = await reviewCartAction({ op: "ensure" })
      if (!reviewed) throw new Error("Could not open preview cart")
      setCartId(reviewed.id)
      setCart(reviewed)
      return reviewed.id
    }
    let cartId = getCartId()

    if (!cartId) {
      const newCart = await createShoppingCartAction()
      cartId = newCart.id
      setCartId(cartId)
      setCart(newCart)
      return cartId
    }

    const pricingContext = await getPricingContextAction()
    const currentCart = cart ?? (await getCart(cartId))
    const regionCart = await ensureCartPricingContext({
      cart: currentCart,
      cartId,
      pricingContext,
    })
    if (regionCart !== currentCart) {
      setCart(regionCart)
    }

    return cartId
  }

  const addItem = async (variantId: string, quantity: number) => {
    setIsLoading(true)
    try {
      const cartId = await ensureCart()
      const updatedCart = reviewMode
        ? await reviewCartAction({ op: "add", variantId, quantity })
        : await addToCart({ cartId, variantId, quantity })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to add item", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const pendingMix = useRef<{ selection: string; operation: string } | null>(null)
  const addFilamentMix = async (items: { variant_id: string; quantity: number }[]) => {
    setIsLoading(true)
    try {
      const cartId = await ensureCart()
      const selection = JSON.stringify([cartId, items.map(({variant_id, quantity}) => [variant_id, quantity]).sort()])
      const key = "_3db_pending_mix:" + selection
      if (pendingMix.current?.selection !== selection) {
        // Only an operation ID, never credentials, survives a page reload.
        let operation: string | null = null
        try { operation = sessionStorage.getItem(key) } catch { /* in-memory fallback */ }
        if (!operation || !/^[a-f0-9-]{36}$/.test(operation)) operation = crypto.randomUUID()
        pendingMix.current = { selection, operation }
        try { sessionStorage.setItem(key, operation) } catch { /* in-memory fallback */ }
      }
      const result = await addFilamentMixAction(cartId, items, pendingMix.current.operation)
      if (!result.success) {
        throw new Error(result.reviewCart ? "REVIEW_EXISTING_CART" : "Could not add the filament mix")
      }
      pendingMix.current = null
      try { sessionStorage.removeItem(key) } catch { /* storage unavailable */ }
      try {
        setCart(reviewMode ? await reviewCartAction({ op: "read" }) : await getCart(cartId))
      } catch {
        // The add already succeeded; a failed refresh must not invite a duplicate add.
        void refreshCart()
      }
    } finally {
      setIsLoading(false)
    }
  }

  const addBundle = async (
    bundleId: string,
    quantity: number,
    items: BundleCartSelection[]
  ) => {
    setIsLoading(true)
    try {
      const cartId = await ensureCart()
      const updatedCart = reviewMode
        ? await reviewCartAction({ op: "addBundle", bundleId, quantity, items })
        : await addBundleToCart({
        cartId,
        bundleId,
        quantity,
        items,
      })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to add bundle", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const updateItem = async (lineItemId: string, quantity: number) => {
    setIsLoading(true)
    try {
      const cartId = getCartId()
      if (!cartId) {
        throw new Error("No cart found")
      }

      const updatedCart = reviewMode ? await reviewCartAction({ op: "update", lineItemId, quantity }) : await updateLineItem({ cartId, lineItemId, quantity })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to update item", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const removeItem = async (lineItemId: string) => {
    setIsLoading(true)
    try {
      const cartId = getCartId()
      if (!cartId) {
        throw new Error("No cart found")
      }

      const updatedCart = reviewMode ? await reviewCartAction({ op: "remove", lineItemId }) : await deleteLineItem({ cartId, lineItemId })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to remove item", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const removeBundle = async (bundleId: string) => {
    setIsLoading(true)
    try {
      const cartId = getCartId()
      if (!cartId) {
        throw new Error("No cart found")
      }

      const updatedCart = reviewMode
        ? await reviewCartAction({ op: "removeBundle", bundleId })
        : await removeBundleFromCart({
        cartId,
        bundleId,
      })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to remove bundle", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const updateBundle = async (bundleId: string, quantity: number) => {
    setIsLoading(true)
    try {
      const cartId = getCartId()
      if (!cartId) {
        throw new Error("No cart found")
      }

      const updatedCart = reviewMode
        ? await reviewCartAction({ op: "updateBundle", bundleId, quantity })
        : await updateBundleInCart({
        cartId,
        bundleId,
        quantity,
      })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to update bundle", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const applyPromotion = async (promoCode: string) => {
    setIsLoading(true)
    try {
      const cartId = getCartId()
      if (!cartId) {
        throw new Error("No cart found")
      }

      const updatedCart = reviewMode ? await reviewCartAction({ op: "addPromotion", promoCode }) : await addPromotionCode({ cartId, promoCode })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to apply promotion", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const removePromotion = async (promoCode: string) => {
    setIsLoading(true)
    try {
      const cartId = getCartId()
      if (!cartId) {
        throw new Error("No cart found")
      }

      const updatedCart = reviewMode ? await reviewCartAction({ op: "removePromotion", promoCode }) : await removePromotionCode({ cartId, promoCode })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to remove promotion", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <CartContext.Provider
      value={{
        cart,
        isLoading,
        addItem,
        addFilamentMix,
        addBundle,
        updateItem,
        removeItem,
        removeBundle,
        updateBundle,
        applyPromotion,
        removePromotion,
        refreshCart,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const context = useContext(CartContext)
  if (context === undefined) {
    throw new Error("useCart must be used within a CartProvider")
  }
  return context
}
