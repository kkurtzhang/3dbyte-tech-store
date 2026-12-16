import { addMultipleToCartAction, addToCartAction, createShoppingCartAction } from "../cart"
import { addFilamentMixAction } from "../filament-mix"
import { reorderAction } from "../reorder"
import { ensureCartPricingContext } from "@/lib/medusa/cart"
import { persistPricingContext } from "@/lib/medusa/regions.server"

const mockCreate = jest.fn(async () => ({ id: "cart_new", guest: true }))
const mockJar = { get: jest.fn(), set: jest.fn() }
jest.mock("next/headers", () => ({ cookies: async () => mockJar }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("@/lib/medusa/client", () => ({
  sdk: { client: { fetch: (...args: []) => mockCreate(...args) }, store: { order: { retrieve: async () => ({
    order: { items: [{ variant_id: "variant_blue", quantity: 2, title: "Blue" }] },
  }) } } },
}))
jest.mock("@/lib/medusa/cart", () => ({
  getCart: jest.fn(async () => ({ id: "cart_new" })),
  addToCart: jest.fn(async () => ({ id: "cart_new" })),
  addLineItems: jest.fn(async () => ({ id: "cart_new" })),
  ensureCartPricingContext: jest.fn(),
}))
jest.mock("@/lib/medusa/regions.server", () => ({
  getPricingContext: async () => ({ region_id: "reg_au" }),
  persistPricingContext: jest.fn(),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockJar.get.mockReturnValue(undefined)
})

test("browser cart creation uses the server region and leaves cart storage to the provider", async () => {
  await expect(createShoppingCartAction()).resolves.toEqual({ id: "cart_new" })
  expect(mockCreate).toHaveBeenCalledWith("/store/shopping-carts", expect.objectContaining({ body: expect.objectContaining({region_id: "reg_au"}) }))
  expect(persistPricingContext).toHaveBeenCalledWith({ region_id: "reg_au" })
  expect(mockJar.set).toHaveBeenCalledWith(expect.objectContaining({
    name: "_3db_shopping_cart", httpOnly: true, maxAge: 3600, sameSite: "lax",
  }))
})

const actions = [
  { label: "single", run: () => addToCartAction("variant_blue", 2) },
  { label: "batch", run: () => addMultipleToCartAction([{ variantId: "variant_blue", quantity: 2 }]) },
  { label: "reorder", run: () => reorderAction("order_fixture") },
]

test.each(actions)("$label creates and stores one cart when needed", async ({ run }) => {
  expect((await run()).success).toBe(true)
  expect(mockCreate).toHaveBeenCalledTimes(1)
  expect(mockCreate).toHaveBeenCalledWith("/store/shopping-carts", expect.objectContaining({ body: expect.objectContaining({region_id: "reg_au"}) }))
  expect(mockJar.set).toHaveBeenCalledWith("_medusa_cart_id", "cart_new")
  expect(persistPricingContext).not.toHaveBeenCalled()
})

test.each(actions)("$label keeps an existing cart", async ({ run, label }) => {
  mockJar.get.mockReturnValue({ value: "cart_known" })
  expect((await run()).success).toBe(true)
  expect(mockCreate).not.toHaveBeenCalled()
  expect(mockJar.set).not.toHaveBeenCalled()
  if (label !== "reorder") {
    expect(ensureCartPricingContext).toHaveBeenCalledWith({
      cartId: "cart_known", pricingContext: { region_id: "reg_au" },
    })
  }
})

test("a missing guest cookie does not create a replacement cart or change the existing one", async () => {
  mockJar.get.mockImplementation((key: string) => key === "_medusa_cart_id" ? { value: "cart_saved" } : undefined)
  const result = await addFilamentMixAction("cart_saved", [{ variant_id: "variant_blue", quantity: 1 }], crypto.randomUUID())
  expect(result).toEqual({ success: false, reviewCart: true })
  expect(mockCreate).not.toHaveBeenCalled()
  expect(mockJar.set).not.toHaveBeenCalled()
})
