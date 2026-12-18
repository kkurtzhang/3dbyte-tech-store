import { sdk } from "./client"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"

export async function getFilamentBulkOffer(): Promise<FilamentBulkOffer | null> {
  try {
    const { offer } = await sdk.client.fetch<{ offer: FilamentBulkOffer | null }>("/store/filament-bulk", {
      cache: "no-store",
    })
    return offer
  } catch {
    return null
  }
}
