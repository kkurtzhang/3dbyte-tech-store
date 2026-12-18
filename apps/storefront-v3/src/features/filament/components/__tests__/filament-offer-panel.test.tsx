import { render, screen, within } from "@testing-library/react"
import { FilamentOfferPanel } from "../filament-offer-panel"

jest.mock("../filament-mix-picker", () => ({
  FilamentMixPicker: ({ groups }: { groups: { title: string }[] }) => (
    <ul aria-label="Picker items">{groups.map(group => <li key={group.title}>{group.title}</li>)}</ul>
  ),
}))

const catalogue = {
  offer: {
    product_ids: ["prod_pla", "prod_petg"],
    variant_ids: ["variant_white", "variant_black", "variant_blue"],
    tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
  },
  groups: [
    { id: "prod_pla", title: "PLA", options: [{ id: "variant_white", title: "White", regularPrice: 20, max: 2 }] },
    { id: "prod_petg", title: "PETG", options: [
      { id: "variant_black", title: "Black", regularPrice: 25, max: 2 },
      { id: "variant_blue", title: "Blue", regularPrice: 25, max: 0 },
    ] },
  ],
}

test("shows both server-provided tiers and the collapsed inline picker on the filament category", () => {
  render(<FilamentOfferPanel catalogue={catalogue} context="category" />)
  expect(screen.getByRole("heading", { name: "Mix & Match Filament" })).toBeVisible()
  expect(screen.getByRole("region", { name: "Mix & Match filament" })).toHaveAttribute("id", "mix-and-match")
  const tiers = within(screen.getByRole("list", { name: "Bulk discount tiers" }))
  expect(tiers.getByText("10% off")).toBeVisible()
  expect(tiers.getByText("20% off")).toBeVisible()
  expect(screen.getByText("Choose eligible rolls").parentElement).not.toHaveAttribute("open")
})

test("updates eligibility without claiming selected ineligible or sold-out variants count", () => {
  const { rerender } = render(<FilamentOfferPanel catalogue={catalogue} context="product" selectedVariantId="variant_black" />)
  expect(screen.getByText(/This option counts/)).toBeVisible()
  expect(screen.getByText("Choose more colours")).toBeVisible()
  rerender(<FilamentOfferPanel catalogue={catalogue} context="product" selectedVariantId="variant_blue" />)
  expect(screen.getByText(/This option is sold out/)).toBeVisible()
  rerender(<FilamentOfferPanel catalogue={catalogue} context="product" selectedVariantId="variant_other" />)
  expect(screen.getByText(/This option doesn’t count/)).toBeVisible()
})
