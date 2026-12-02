"use client"

import { createContext, useContext, useEffect, useState, ReactNode } from "react"
import {
  createCart,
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

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<MedusaCart | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const getCartId = (): string | null => {
    if (typeof window === "undefined") return null
    return localStorage.getItem(CART_STORAGE_KEY)
  }

  const setCartId = (cartId: string): void => {
    if (typeof window === "undefined") return
    localStorage.setItem(CART_STORAGE_KEY, cartId)
    document.cookie = `${CART_COOKIE}=${encodeURIComponent(cartId)}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`
  }

  const clearCartId = (): void => {
    if (typeof window === "undefined") return
    localStorage.removeItem(CART_STORAGE_KEY)
    document.cookie = `${CART_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
  }

  const refreshCart = async () => {
    try {
      const cartId = getCartId()
      if (!cartId) {
        setCart(null)
        return
      }

      const cartData = await getCart(cartId)
      setCart(cartData)
    } catch (error) {
      console.error("Failed to refresh cart", error)
      // If cart not found, clear the stored ID
      clearCartId()
      setCart(null)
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
      document.cookie = `${CART_COOKIE}=${encodeURIComponent(cartId)}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`
    }
    refreshCart()
  }, [])

  const ensureCart = async (): Promise<string> => {
    let cartId = getCartId()
    const pricingContext = await getPricingContextAction()

    if (!cartId) {
      const newCart = await createCart(pricingContext.region_id)
      cartId = newCart.id
      setCartId(cartId)
      setCart(newCart)
      return cartId
    }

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
      const updatedCart = await addToCart({ cartId, variantId, quantity })
      setCart(updatedCart)
    } catch (error) {
      console.error("Failed to add item", error)
      throw error
    } finally {
      setIsLoading(false)
    }
  }

  const addFilamentMix = async (items: { variant_id: string; quantity: number }[]) => {
    setIsLoading(true)
    try {
      const cartId = await ensureCart()
      const result = await addFilamentMixAction(cartId, items)
      if (!result.success) throw new Error("Could not add the filament mix")
      try {
        setCart(await getCart(cartId))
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
      const updatedCart = await addBundleToCart({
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

      const updatedCart = await updateLineItem({ cartId, lineItemId, quantity })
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

      const updatedCart = await deleteLineItem({ cartId, lineItemId })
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

      const updatedCart = await removeBundleFromCart({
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

      const updatedCart = await updateBundleInCart({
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

      const updatedCart = await addPromotionCode({ cartId, promoCode })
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

      const updatedCart = await removePromotionCode({ cartId, promoCode })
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
