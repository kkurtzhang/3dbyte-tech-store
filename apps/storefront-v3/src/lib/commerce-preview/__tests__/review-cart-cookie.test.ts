import { scopedCartCookies, getScopedCartId } from "../review-cart-cookie"

describe("preview-only signed cart selection", () => {
  const backup = process.env
  beforeEach(() => {
    process.env = { ...backup, APP_ENV: "commerce-preview", NODE_ENV: "production",
      COMMERCE_PREVIEW_REVIEW_INGRESS: "true", ORDER_ACCESS_TOKEN_SECRET: "synthetic-fixture-signed-cart-secret-not-a-real-key" }
  })
  afterEach(() => { process.env = backup; jest.restoreAllMocks() })

  const Reader = (values: Record<string, string>) => ({
    get(name: string) { return name in values ? { value: values[name] } : undefined },
  })

  it("accepts only the signed, current cart bound to the same private browser", () => {
    const cookies = scopedCartCookies("cart_localfixture")
    const entries = Object.fromEntries(cookies.map(c => [c.name, c.value]))
    expect(cookies.every(c => c.httpOnly && c.secure && c.path === "/")).toBe(true)
    expect(getScopedCartId(Reader(entries))).toBe("cart_localfixture")
    expect(getScopedCartId(Reader({ _medusa_cart_id: entries._medusa_cart_id }))).toBeUndefined()
    expect(getScopedCartId(Reader({ ...entries, _medusa_cart_id: "cart_someother" }))).toBeUndefined()
  })

  it("fails closed on malformed or expired bindings", () => {
    jest.spyOn(Date, "now").mockReturnValue(1797380000000)
    const entries = Object.fromEntries(scopedCartCookies("cart_localfixture").map(c => [c.name, c.value]))
    expect(getScopedCartId(Reader({ ...entries, "__Host-3db_preview_cart": "not a binding" }))).toBeUndefined()
    jest.spyOn(Date, "now").mockReturnValue(1797387201000)
    expect(getScopedCartId(Reader(entries))).toBeUndefined()
  })

  it("does not change the ordinary app's native cart cookie contract", () => {
    process.env.APP_ENV = "production"
    expect(getScopedCartId(Reader({ _medusa_cart_id: "cart_localfixture" }))).toBe("cart_localfixture")
  })
})
