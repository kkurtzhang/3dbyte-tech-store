import { permanentRedirect } from "next/navigation"
import { FILAMENT_OFFER_PATH } from "@/features/filament/lib/mix-catalogue"

export default function FilamentMixPage() {
  permanentRedirect(FILAMENT_OFFER_PATH)
}
