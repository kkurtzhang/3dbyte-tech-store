import { getFilamentMixCatalogue } from "../filament-bulk"
import { sdk } from "../client"

jest.mock("../client", () => ({ sdk: { client: { fetch: jest.fn() } } }))

const fetch = jest.mocked(sdk.client.fetch)
const pricing = { country_code: "au", currency_code: "aud", region_id: "region_au" }
const offer = {
  product_ids: ["prod_pla", "prod_excluded"],
  variant_ids: ["variant_verified", "variant_preorder", "variant_other_currency", "variant_sold_out", "variant_excluded"],
  tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
}
const price = { currency_code: "aud", calculated_amount: 25 }

beforeEach(() => fetch.mockReset())

test("loads current Medusa stock for the exact eligible product and variant IDs", async () => {
  fetch.mockResolvedValueOnce({ offer }).mockResolvedValueOnce({ products: [
    { id: "prod_pla", title: "PLA", discountable: true, variants: [
      { id: "variant_verified", title: "White", calculated_price: price, inventory_quantity: 8 },
      { id: "variant_no_offer", title: "Blue", calculated_price: price, inventory_quantity: 20 },
      { id: "variant_preorder", title: "Green", calculated_price: price, preorder_variant: { status: "enabled" } },
      { id: "variant_other_currency", title: "Black", calculated_price: { ...price, currency_code: "nzd" }, inventory_quantity: 10 },
      { id: "variant_sold_out", title: "Red", calculated_price: price, inventory_quantity: 0, metadata: { colour_hex: "#FF0000" } },
    ] },
    { id: "prod_excluded", title: "PETG", discountable: false, variants: [
      { id: "variant_excluded", title: "Red", calculated_price: price, inventory_quantity: 9 },
    ] },
  ] })

  await expect(getFilamentMixCatalogue(pricing)).resolves.toEqual({
    offer,
    groups: [{ id: "prod_pla", title: "PLA", options: [
      { id: "variant_verified", title: "White", regularPrice: 25, max: 8, managedInventory: true, colourHex: "#f2f1ee" },
      { id: "variant_sold_out", title: "Red", regularPrice: 25, max: 0, managedInventory: true, colourHex: "#FF0000" },
    ] }],
  })
  expect(fetch).toHaveBeenNthCalledWith(2, "/store/products", expect.objectContaining({
    cache: "no-store",
    query: expect.objectContaining({ id: offer.product_ids, region_id: "region_au", country_code: "au" }),
  }))
})

test("does not expose the offer in NZ or when live stock cannot be verified", async () => {
  await expect(getFilamentMixCatalogue({ ...pricing, country_code: "nz", currency_code: "nzd" })).resolves.toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  fetch.mockRejectedValueOnce(new Error("stock service unavailable"))
  await expect(getFilamentMixCatalogue(pricing, offer)).resolves.toBeNull()
})
