import { fireEvent, render, screen } from "@testing-library/react"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"
import type { MedusaCart } from "@/lib/medusa/types"
import { FilamentCartProgress } from "../filament-cart-progress"
import { loadCartFilamentCatalogue } from "@/app/actions/filament-catalogue"

jest.mock("@/app/actions/filament-catalogue", () => ({ loadCartFilamentCatalogue: jest.fn() }))
jest.mock("lucide-react", () => ({ Layers3: () => null }))
jest.mock("../filament-mix-picker", () => ({
  FilamentMixPicker: ({ onAdded }: { onAdded: () => void }) => <button onClick={onAdded}>Add mix to cart</button>,
}))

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
    promotions: quantity >= 5 ? [{ code: quantity >= 10 ? "FILAMENT-MIX-10" : "FILAMENT-MIX-5" }] : [],
  } as MedusaCart
}

test("recalculates the reminder and displays only the applied tier for eligible cart rolls", () => {
  const { rerender } = render(<FilamentCartProgress cart={makeCart(4)} offer={offer} />)
  expect(screen.getByText("Add 1 more eligible roll to unlock 10% off.")).toBeVisible()
  expect(screen.queryByText(/discount applied/)).not.toBeInTheDocument()

  rerender(<FilamentCartProgress cart={makeCart(5)} offer={offer} />)
  expect(screen.getByText("5-roll discount applied. 10% off eligible rolls.")).toBeVisible()
  expect(screen.getByText("Add 5 more eligible rolls to unlock 20% off.")).toBeVisible()

  rerender(<FilamentCartProgress cart={makeCart(9)} offer={offer} />)
  expect(screen.getByText("Add 1 more eligible roll to unlock 20% off.")).toBeVisible()

  rerender(<FilamentCartProgress cart={makeCart(10)} offer={offer} />)
  expect(screen.getByText("Best tier applied. 20% off eligible rolls.")).toBeVisible()
  expect(screen.queryByText(/more eligible roll/)).not.toBeInTheDocument()

  rerender(<FilamentCartProgress cart={makeCart(9, "nzd")} offer={offer} />)
  expect(screen.queryByLabelText("Filament bulk pricing")).not.toBeInTheDocument()
})

test("opens the picker in the current cart and returns focus after adding", async () => {
  jest.mocked(loadCartFilamentCatalogue).mockResolvedValue({
    offer,
    groups: [{ id: "pla", title: "PLA", options: [{ id: "black", title: "Black", regularPrice: 20, max: 5 }] }],
  })
  render(<FilamentCartProgress cart={makeCart(5)} offer={offer} />)
  fireEvent.click(screen.getByRole("button", { name: "Add eligible rolls" }))
  const add = await screen.findByRole("button", { name: "Add mix to cart" })
  fireEvent.click(add)
  expect(screen.getByText("Rolls added to your cart.")).toBeVisible()
  expect(screen.getByRole("button", { name: "Add eligible rolls" })).toHaveFocus()
})

test("allows browsing if the picker is unavailable", async () => {
  jest.mocked(loadCartFilamentCatalogue).mockRejectedValueOnce(new Error("connection failed"))
  render(<FilamentCartProgress cart={makeCart(5)} offer={offer} />)
  fireEvent.click(screen.getByRole("button", { name: "Add eligible rolls" }))
  expect(await screen.findByRole("link", { name: "Browse filament" })).toHaveAttribute("href", "/categories/filament#mix-and-match")
})
