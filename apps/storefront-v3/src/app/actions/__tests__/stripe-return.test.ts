/** @jest-environment node */
import { cookies } from "next/headers"
import {
  completePreorderCart,
  getCart,
  initiatePaymentSession,
} from "@/lib/medusa/cart"
import { verifyOrderAccessToken } from "@/lib/order-access/token"
import { initPaymentSessionAction } from "../checkout"
import { inspectStripeReturn, finishStripeReturn } from "../stripe-return"

jest.mock("next/headers", () => ({ cookies: jest.fn() }))
jest.mock("@/lib/medusa/cart", () => ({
  getCart: jest.fn(),
  initiatePaymentSession: jest.fn(),
  completePreorderCart: jest.fn(),
}))
jest.mock("@/lib/medusa/shipping", () => ({}))

const intent = "pi_abc123"
const cart = "cart_test"
const key = "test-only-order-access-secret-never-use-for-real"
const session = {
  provider_id: "pp_stripe_stripe",
  status: "pending",
  data: { id: intent, client_secret: intent + "_secret_mock" },
}
const jar = new Map<string, string>()
const set = jest.fn(({ name, value }: { name: string; value: string }) =>
  jar.set(name, value)
)
const lookup = getCart as jest.Mock
const complete = completePreorderCart as jest.Mock
const collection = { payment_sessions: [session] }

beforeEach(async () => {
  jest.resetAllMocks()
  process.env.ORDER_ACCESS_TOKEN_SECRET = key
  jar.clear()
  jar.set("_medusa_cart_id", cart)
  set.mockImplementation(({ name, value }) => jar.set(name, value))
  ;(cookies as jest.Mock).mockResolvedValue({
    get: (name: string) => ({ value: jar.get(name) }),
    set,
    delete: (name: string) => jar.delete(name),
  })
  lookup.mockResolvedValue({ id: cart, payment_collection: collection })
  ;(initiatePaymentSession as jest.Mock).mockResolvedValue({
    payment_collection: collection,
  })
  complete.mockResolvedValue({
    id: "order_existing",
    email: "not-returned@example.invalid",
  })
  expect((await initPaymentSessionAction()).success).toBe(true)
  lookup.mockClear()
})

it("binds the server-created session; rechecks Medusa and grants only the resulting receipt", async () => {
  expect(set).toHaveBeenCalledWith(
    expect.objectContaining({
      httpOnly: true,
      sameSite: "lax",
      path: "/checkout",
    })
  )
  expect(await inspectStripeReturn(intent)).toEqual({
    state: "check",
    clientSecret: session.data.client_secret,
  })
  expect(complete).not.toHaveBeenCalled()
  expect(await finishStripeReturn(intent)).toEqual({
    state: "confirmed",
    orderId: "order_existing",
    cartId: cart,
  })
  expect(complete).toHaveBeenCalledWith(cart)
  expect(lookup).toHaveBeenCalledTimes(2)
  expect(
    verifyOrderAccessToken({
      token: jar.get("_3db_order_access"),
      secret: key,
      orderId: "order_existing",
    })
  ).toBe(true)
  expect(jar.has("_medusa_cart_id")).toBe(false)
  expect(await finishStripeReturn(intent)).toEqual({ state: "unavailable" })
  expect(complete).toHaveBeenCalledTimes(1)
  expect(initiatePaymentSession).toHaveBeenCalledTimes(1)
})

it("recovers a webhook-first order without needing a client secret", async () => {
  lookup.mockResolvedValue({
    id: cart,
    completed_at: "2026-12-15",
    payment_collection: {
      payment_sessions: [
        { ...session, status: "authorized", data: { id: intent } },
      ],
    },
  })
  expect(await inspectStripeReturn(intent)).toEqual({ state: "ready" })
  expect(await finishStripeReturn(intent)).toMatchObject({
    state: "confirmed",
    orderId: "order_existing",
  })
})

it.each(["unknown", "pi_wrong", "", "pi_foo_secret_bad"])(
  "cannot complete using a forged intent %s",
  async (id) => {
    expect(await finishStripeReturn(id)).toEqual({ state: "unavailable" })
    expect(lookup).not.toHaveBeenCalled()
    expect(complete).not.toHaveBeenCalled()
  }
)

it("fails closed on changed cart, missing proof, expired proof or changed session", async () => {
  jar.set("_medusa_cart_id", "cart_another")
  expect(await finishStripeReturn(intent)).toEqual({ state: "unavailable" })
  jar.set("_medusa_cart_id", cart)
  lookup.mockResolvedValueOnce({
    id: cart,
    payment_collection: {
      payment_sessions: [{ ...session, data: { id: "pi_new" } }],
    },
  })
  expect(await finishStripeReturn(intent)).toEqual({ state: "unavailable" })
  const now = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 7200000)
  try {
    expect(await finishStripeReturn(intent)).toEqual({ state: "unavailable" })
  } finally {
    now.mockRestore()
  }
  jar.clear()
  jar.set("_medusa_cart_id", cart)
  expect(await finishStripeReturn(intent)).toEqual({ state: "unavailable" })
  expect(complete).not.toHaveBeenCalled()
})

it("retains the cart and hides provider details after an ambiguous completion", async () => {
  complete.mockRejectedValueOnce(new Error("provider details"))
  expect(await finishStripeReturn(intent)).toEqual({ state: "pending" })
  expect(jar.get("_medusa_cart_id")).toBe(cart)
  expect(jar.has("_3db_order_access")).toBe(false)
})
