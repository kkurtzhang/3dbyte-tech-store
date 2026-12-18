import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { MedusaCart } from "@/lib/medusa/types"
import { FilamentMixPicker } from "../filament-mix-picker"

let mockCart: MedusaCart | null = null
const mockAddFilamentMix = jest.fn<Promise<void>, [Array<{ variant_id: string; quantity: number }>]>()
jest.mock("@/context/cart-context", () => ({ useCart: () => ({ cart: mockCart, isLoading: false, addFilamentMix: mockAddFilamentMix }) }))
const groups = [
  { id: "pla", title: "PLA", options: [{ id: "variant_black", title: "Black", regularPrice: 20, max: 6 }] },
  { id: "petg", title: "PETG", options: [
    { id: "variant_blue", title: "Blue", regularPrice: 21, max: 8 },
    { id: "variant_red", title: "Red", regularPrice: 21, max: 0 },
  ] },
]
const offer = {
  product_ids: ["pla", "petg"],
  variant_ids: ["variant_black", "variant_blue"],
  tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
}

beforeEach(() => {
  mockCart = null
  mockAddFilamentMix.mockReset()
})

test("selects stocked colours across products and adds the mix once", async () => {
  mockAddFilamentMix.mockResolvedValue(undefined)
  render(<FilamentMixPicker groups={groups} offer={offer} />)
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

test("counts down from the first discount to the higher discount", () => {
  render(<FilamentMixPicker groups={groups} offer={offer} />)
  const black = screen.getByRole("spinbutton", { name: "PLA Black quantity" })
  const blue = screen.getByRole("spinbutton", { name: "PETG Blue quantity" })
  const change = (field: HTMLElement, value: number) => fireEvent.change(field, { target: { value: String(value) } })

  expect(screen.getByText("Add 5 more eligible rolls to unlock 10% off.")).toBeVisible()
  change(black, 4)
  expect(screen.getByText("Add 1 more eligible roll to unlock 10% off.")).toBeVisible()
  change(black, 5)
  expect(screen.getByText("Add 5 more eligible rolls to unlock 20% off.")).toBeVisible()
  change(blue, 4)
  expect(screen.getByText("Add 1 more eligible roll to unlock 20% off.")).toBeVisible()
  change(blue, 5)
  expect(screen.getByText("Highest discount reached: 20% off eligible rolls when added to your cart.")).toBeVisible()
  change(blue, 4)
  expect(screen.getByText("Add 1 more eligible roll to unlock 20% off.")).toBeVisible()
})

test("includes eligible rolls already in the cart without counting preorder lines", () => {
  mockCart = {
    region: { currency_code: "aud" },
    items: [
      { variant_id: "variant_black", quantity: 5, is_discountable: true },
      { variant_id: "variant_blue", quantity: 5, is_discountable: true, metadata: { preorder_status: "enabled" } },
    ],
  } as MedusaCart
  render(<FilamentMixPicker groups={groups} offer={offer} />)
  expect(screen.getByText("Add 5 more eligible rolls to unlock 20% off.")).toBeVisible()
  fireEvent.change(screen.getByRole("spinbutton", { name: "PETG Blue quantity" }), { target: { value: "4" } })
  expect(screen.getByText("Add 1 more eligible roll to unlock 20% off.")).toBeVisible()
})

test("retains the selected colours if the batch is rejected", async () => {
  mockAddFilamentMix.mockRejectedValue(new Error("insufficient stock"))
  render(<FilamentMixPicker groups={groups} offer={offer} />)
  const input = screen.getByRole("spinbutton", { name: "PLA Black quantity" })
  fireEvent.change(input, { target: { value: "12" } })
  expect(input).toHaveValue(6)
  fireEvent.click(screen.getByRole("button", { name: "Add mix to cart" }))
  await waitFor(() => expect(screen.getByText(/Your selection is still here/)).toBeVisible())
  expect(input).toHaveValue(6)
})

test("an unconfirmed add keeps the selection and points to the cart without blaming stock", async () => {
  mockAddFilamentMix.mockRejectedValue(new Error("Could not add the filament mix"))
  render(<FilamentMixPicker groups={groups} offer={offer} />)
  const input = screen.getByRole("spinbutton", { name: "PLA Black quantity" })
  fireEvent.change(input, { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "Add mix to cart" }))

  const link = await screen.findByRole("link", { name: "Check your cart" })
  expect(link).toHaveAttribute("href", "/cart")
  expect(link.parentElement).toHaveTextContent("Your selection is still here.")
  expect(link.parentElement).not.toHaveTextContent(/stock|sold out/i)
  expect(screen.getByText("Sold out")).toBeVisible()
  expect(input).toHaveValue(2)
  expect(mockAddFilamentMix).toHaveBeenCalledTimes(1)
})

test("keeps the selection and offers the existing cart when the guest session needs review", async () => {
  mockAddFilamentMix.mockRejectedValue(new Error("REVIEW_EXISTING_CART"))
  render(<FilamentMixPicker groups={groups} offer={offer} />)
  const input = screen.getByRole("spinbutton", { name: "PLA Black quantity" })
  fireEvent.change(input, { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "Add mix to cart" }))
  expect(await screen.findByRole("link", { name: "Review your existing cart" })).toHaveAttribute("href", "/cart")
  expect(input).toHaveValue(2)
  expect(mockAddFilamentMix).toHaveBeenCalledTimes(1)
})

test("accounts for existing physical stock and isolates controls across simultaneous pickers", async () => {
  mockAddFilamentMix.mockResolvedValue(undefined)
  mockCart = { region: { currency_code: "aud" }, items: [
    { variant_id: "variant_black", quantity: 5, is_discountable: true },
  ] } as MedusaCart
  const onAdded = jest.fn()

  render(<><FilamentMixPicker groups={groups} offer={offer} onAdded={onAdded} /><FilamentMixPicker groups={groups} offer={offer} /></>)
  const [first, second] = screen.getAllByRole("spinbutton", { name: "PLA Black quantity" })
  expect(first.id).not.toBe(second.id)
  expect(first).toHaveAttribute("max", "1")
  fireEvent.change(first, { target: { value: "4" } })
  expect(first).toHaveValue(1)
  expect(second).toHaveValue(0)
  fireEvent.click(screen.getAllByRole("button", { name: "Add mix to cart" })[0])
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1))
  expect(mockAddFilamentMix).toHaveBeenCalledWith([{ variant_id: "variant_black", quantity: 1 }])
})
