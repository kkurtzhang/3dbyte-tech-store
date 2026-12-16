"use client"

import { loadStripe } from "@stripe/stripe-js/pure"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import {
  finishStripeReturn,
  inspectStripeReturn,
} from "@/app/actions/stripe-return"
import { Button } from "@/components/ui/button"
import { CART_STORAGE_KEY, useCart } from "@/context/cart-context"

type State = "checking" | "pending" | "unavailable" | "declined"

async function checkOrder(intent: string) {
  const status = await inspectStripeReturn(intent)
  if (status.state === "pending" || status.state === "unavailable")
    return status
  if (status.state === "check") {
    const key = process.env.NEXT_PUBLIC_STRIPE_KEY
    const stripe = key ? await loadStripe(key) : null
    // Read only. Never create, confirm or capture another payment here.
    const result = await stripe?.retrievePaymentIntent(status.clientSecret)
    const payment = result?.paymentIntent
    if (!payment || payment.id !== intent) return { state: "pending" } as const
    if (
      payment.status === "canceled" ||
      payment.status === "requires_payment_method"
    ) {
      return { state: "declined" } as const
    }
    if (
      payment.status !== "requires_capture" &&
      payment.status !== "succeeded"
    ) {
      return { state: "pending" } as const
    }
  }
  return finishStripeReturn(intent)
}

export function StripeReturn({ intent }: { intent: string }) {
  const { clearCart } = useCart()
  const clear = useRef(clearCart)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<State>(intent ? "checking" : "unavailable")
  const request = useRef<ReturnType<typeof checkOrder> | null>(null)

  useEffect(() => {
    if (!intent) return
    let active = true
    // Reuse the same request during React's development effect replay.
    request.current ??= checkOrder(intent)
    request.current
      .then((result) => {
        if (!active) return
        if (result.state !== "confirmed") {
          setState(result.state)
          return
        }
        try {
          if (localStorage.getItem(CART_STORAGE_KEY) === result.cartId)
            clear.current()
        } catch {
          // Storage may be disabled. The receipt still has its HTTP-only proof.
        }
        window.location.replace(
          "/order/confirmed/" + encodeURIComponent(result.orderId)
        )
      })
      .catch(() => {
        if (active) setState("pending")
      })
    return () => {
      active = false
    }
  }, [attempt, intent])

  return (
    <section
      className="mx-auto max-w-lg space-y-5 rounded-lg border bg-card p-6"
      aria-live="polite"
    >
      <h1 className="text-2xl font-semibold">
        {state === "checking"
          ? "Checking your order"
          : state === "declined"
            ? "Payment not completed"
            : "Order not confirmed yet"}
      </h1>
      <p role="status">
        {state === "checking" &&
          "Please keep this page open while we check your payment."}
        {state === "pending" &&
          "We’re still checking your order. Please don’t pay again. Check your email or try checking the order status again."}
        {state === "unavailable" &&
          "We couldn’t match this return to your checkout. Please don’t pay again. Check your email or contact us for help."}
        {state === "declined" &&
          "Your payment didn’t go through. If you see a charge, contact us before trying again."}
      </p>
      {state === "pending" && (
        <Button
          onClick={() => {
            request.current = null
            setState("checking")
            setAttempt((n) => n + 1)
          }}
        >
          Check order status
        </Button>
      )}
      {state !== "checking" && (
        <Link className="block underline" href="/contact">
          Contact us
        </Link>
      )}
    </section>
  )
}
