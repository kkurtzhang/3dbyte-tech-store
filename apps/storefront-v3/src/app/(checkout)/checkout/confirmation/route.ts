// Stripe can append a client secret. Never render this request or forward the
// original query to a layout, analytics script, external URL or order endpoint.
export function GET(request: Request) {
  const ids = new URL(request.url).searchParams.getAll("payment_intent")
  const intent =
    ids.length === 1 && /^pi_[a-zA-Z0-9]{1,128}$/.test(ids[0])
      ? "?intent=" + ids[0]
      : ""

  return new Response(null, {
    status: 303,
    headers: {
      Location: "/checkout/status" + intent,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  })
}
