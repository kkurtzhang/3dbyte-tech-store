/** @jest-environment node */
import { GET } from "../route"

describe("Stripe return", () => {
  it.each([
    [
      "payment_intent=pi_abc123&payment_intent_client_secret=not-for-logs&redirect_status=succeeded&order=order_fake",
      "?intent=pi_abc123",
    ],
    ["payment_intent=pi_abc&payment_intent=pi_def", ""],
    ["payment_intent=pi_1_secret_2", ""],
    ["redirect_status=succeeded", ""],
    ["payment_intent=https://example.com", ""],
  ])(
    "strips untrusted parameters without completing on GET: %s",
    (query, expected) => {
      const response = GET(
        new Request("https://shop.example/checkout/confirmation?" + query)
      )
      expect(response.status).toBe(303)
      expect(response.headers.get("location")).toBe(
        "/checkout/status" + expected
      )
      expect(response.headers.get("cache-control")).toContain("no-store")
      expect(response.headers.get("referrer-policy")).toBe("no-referrer")
      expect(response.headers.get("set-cookie")).toBeNull()
    }
  )
})
