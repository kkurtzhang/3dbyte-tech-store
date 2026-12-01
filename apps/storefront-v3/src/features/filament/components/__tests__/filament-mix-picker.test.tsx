import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FilamentMixPicker } from "../filament-mix-picker"

const mockAddFilamentMix = jest.fn<Promise<void>, [Array<{ variant_id: string; quantity: number }>]>()
jest.mock("@/context/cart-context", () => ({ useCart: () => ({ addFilamentMix: mockAddFilamentMix }) }))
const groups = [
  { id: "pla", title: "PLA", options: [{ id: "variant_black", title: "Black", regularPrice: 20, max: 6 }] },
  { id: "petg", title: "PETG", options: [
    { id: "variant_blue", title: "Blue", regularPrice: 21, max: 8 },
    { id: "variant_red", title: "Red", regularPrice: 21, max: 0 },
  ] },
]
const tiers = [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }]

beforeEach(() => {
  mockAddFilamentMix.mockReset()
})

test("selects stocked colours across products and adds the mix once", async () => {
  mockAddFilamentMix.mockResolvedValue(undefined)
  render(<FilamentMixPicker groups={groups} tiers={tiers} />)
  const add = screen.getByRole("button", { name: "Add mix to cart" })
  expect(add).toBeDisabled()
  expect(screen.getByText("Sold out")).toBeVisible()
  fireEvent.change(screen.getByRole("spinbutton", { name: "PLA Black quantity" }), { target: { value: "3" } })
  fireEvent.change(screen.getByRole("spinbutton", { name: "PETG Blue quantity" }), { target: { value: "2" } })
  expect(screen.getByText("5 rolls selected")).toBeVisible()
  fireEvent.click(add)
  expect(await screen.findByRole("link", { name: "View cart and savings" })).toHaveAttribute("href", "/cart")
  expect(mockAddFilamentMix).toHaveBeenCalledTimes(1)
  expect(mockAddFilamentMix).toHaveBeenCalledWith([
    { variant_id: "variant_black", quantity: 3 }, { variant_id: "variant_blue", quantity: 2 },
  ])
})

test("retains the selected colours if the batch is rejected", async () => {
  mockAddFilamentMix.mockRejectedValue(new Error("insufficient stock"))
  render(<FilamentMixPicker groups={groups} tiers={tiers} />)
  const input = screen.getByRole("spinbutton", { name: "PLA Black quantity" })
  fireEvent.change(input, { target: { value: "12" } })
  expect(input).toHaveValue(6)
  fireEvent.click(screen.getByRole("button", { name: "Add mix to cart" }))
  await waitFor(() => expect(screen.getByText(/Your selection is still here/)).toBeVisible())
  expect(input).toHaveValue(6)
})
