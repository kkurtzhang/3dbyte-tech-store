import type { Metadata } from "next"
import { StripeReturn } from "@/features/checkout/components/stripe-return"

export const metadata: Metadata = {
  title: "Check your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function CheckoutStatusPage({
  searchParams,
}: {
  searchParams: Promise<{ intent?: string | string[] }>
}) {
  const { intent } = await searchParams
  const id =
    typeof intent === "string" && /^pi_[a-zA-Z0-9]{1,128}$/.test(intent)
      ? intent
      : ""
  return <StripeReturn key={id} intent={id} />
}
