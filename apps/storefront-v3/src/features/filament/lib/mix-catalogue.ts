import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"

export const FILAMENT_CATEGORY_PATH = "/categories/filament"
export const FILAMENT_OFFER_PATH = FILAMENT_CATEGORY_PATH + "#mix-and-match"

export type FilamentMixOption = {
  id: string
  title: string
  regularPrice: number
  max: number
  managedInventory?: boolean
  colourHex?: string
}

export type FilamentMixGroup = {
  id: string
  title: string
  options: FilamentMixOption[]
}

export type FilamentMixCatalogue = {
  offer: FilamentBulkOffer
  groups: FilamentMixGroup[]
}
