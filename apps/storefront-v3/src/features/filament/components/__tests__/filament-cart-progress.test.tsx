import { render, screen } from "@testing-library/react"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"
import type { MedusaCart } from "@/lib/medusa/types"
import { FilamentCartProgress } from "../filament-cart-progress"

const offer: FilamentBulkOffer = {
  product_ids: ["pla", "petg"],
  variant_ids: ["black", "blue"],
  tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
}

function makeCart(quantity: number, currency_code = "aud"): MedusaCart {
  return {
    region: { currency_code },
    items: [
      { variant_id: "black", quantity: 3, is_discountable: true },
      { variant_id: "blue", quantity: quantity - 3, is_discountable: true },
      { variant_id: "other", quantity: 3, is_discountable: true },
      { variant_id: "black", quantity: 3, is_discountable: true, metadata: { bundle_id: "kit" } },
      { variant_id: "blue", quantity: 3, is_discountable: true, metadata: { preorder_status: "enabled" } },
      { variant_id: "blue", quantity: 3, is_discountable: false },
    ],
    promotions: [{ code: quantity >= 10 ? "FILAMENT-MIX-10" : "FILAMENT-MIX-5" }],
  } as MedusaCart
}

test("recalculates the reminder and displays only the applied tier for eligible cart rolls", () => {
  const { rerender } = render(<FilamentCartProgress cart={makeCart(5)} offer={offer} />)
  expect(screen.getByText("10% off eligible rolls applied.")).toBeVisible()
  expect(screen.getByText("Add 5 more eligible rolls to unlock 20% off.")).toBeVisible()

  rerender(<FilamentCartProgress cart={makeCart(9)} offer={offer} />)
  expect(screen.getByText("Add 1 more eligible roll to unlock 20% off.")).toBeVisible()

  rerender(<FilamentCartProgress cart={makeCart(10)} offer={offer} />)
  expect(screen.getByText("20% off eligible rolls applied.")).toBeVisible()
  expect(screen.queryByText(/more eligible roll/)).not.toBeInTheDocument()

  rerender(<FilamentCartProgress cart={makeCart(9, "nzd")} offer={offer} />)
  expect(screen.queryByLabelText("Filament bulk pricing")).not.toBeInTheDocument()
})
