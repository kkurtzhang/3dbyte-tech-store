import { StrictMode } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { loadStripe } from "@stripe/stripe-js/pure"
import {
  finishStripeReturn,
  inspectStripeReturn,
} from "@/app/actions/stripe-return"
import { StripeReturn } from "../stripe-return"

jest.mock("@stripe/stripe-js/pure", () => ({ loadStripe: jest.fn() }))
jest.mock("@/app/actions/stripe-return", () => ({
  inspectStripeReturn: jest.fn(),
  finishStripeReturn: jest.fn(),
}))
jest.mock("@/context/cart-context", () => ({
  useCart: () => ({ clearCart: jest.fn() }),
}))

const check = inspectStripeReturn as jest.Mock
const finish = finishStripeReturn as jest.Mock
const retrieve = jest.fn()
const intent = "pi_mock"
const originalKey = process.env.NEXT_PUBLIC_STRIPE_KEY

beforeEach(() => {
  jest.resetAllMocks()
  process.env.NEXT_PUBLIC_STRIPE_KEY = "mock"
  ;(loadStripe as unknown as jest.Mock).mockResolvedValue({
    retrievePaymentIntent: retrieve,
  })
  check.mockResolvedValue({ state: "check", clientSecret: "session-secret" })
  finish.mockResolvedValue({ state: "pending" })
})

afterAll(() => {
  if (originalKey === undefined) delete process.env.NEXT_PUBLIC_STRIPE_KEY
  else process.env.NEXT_PUBLIC_STRIPE_KEY = originalKey
})

it.each(["succeeded", "requires_capture"])(
  "checks %s once, even with effect replay",
  async (status) => {
    retrieve.mockResolvedValue({ paymentIntent: { id: intent, status } })
    render(
      <StrictMode>
        <StripeReturn intent={intent} />
      </StrictMode>
    )
    await screen.findByRole("button", { name: "Check order status" })
    expect(check).toHaveBeenCalledTimes(1)
    expect(retrieve).toHaveBeenCalledWith("session-secret")
    expect(finish).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledWith(intent)
    expect(screen.getByRole("status")).toHaveTextContent("don’t pay again")
  }
)

it("rechecks a processing payment without resubmitting or loading another session", async () => {
  retrieve.mockResolvedValue({
    paymentIntent: { id: intent, status: "processing" },
  })
  render(<StripeReturn intent={intent} />)
  fireEvent.click(
    await screen.findByRole("button", { name: "Check order status" })
  )
  await waitFor(() => expect(retrieve).toHaveBeenCalledTimes(2))
  expect(finish).not.toHaveBeenCalled()
  expect(
    screen.queryByRole("button", { name: /pay now/i })
  ).not.toBeInTheDocument()
})

it.each(["canceled", "requires_payment_method"])(
  "never completes %s",
  async (status) => {
    retrieve.mockResolvedValue({ paymentIntent: { id: intent, status } })
    render(<StripeReturn intent={intent} />)
    await screen.findByText("Payment not completed")
    expect(finish).not.toHaveBeenCalled()
  }
)

it("will not use a different successful intent or an untrusted receipt", async () => {
  retrieve.mockResolvedValue({
    paymentIntent: { id: "pi_other", status: "succeeded" },
  })
  render(<StripeReturn intent={intent} />)
  await screen.findByRole("button", { name: "Check order status" })
  expect(finish).not.toHaveBeenCalled()
})

it("leaves a missing return safe and links support", () => {
  render(<StripeReturn intent="" />)
  expect(screen.getByRole("link", { name: "Contact us" })).toHaveAttribute(
    "href",
    "/contact"
  )
  expect(check).not.toHaveBeenCalled()
  expect(finish).not.toHaveBeenCalled()
})
