import "server-only"

export const GRANT_COOKIE = "_3db_shopping_cart"

export const grantCookie = (value: string) => ({
  name: GRANT_COOKIE, value, httpOnly: true, secure: process.env.NODE_ENV === "production",
  path: "/", sameSite: "lax" as const, maxAge: 3600,
})

export function shoppingProof(value: string | undefined, id: string, purpose: "mix" | "transfer"): Record<string, string> {
  const [cart, mix, transfer, ...extra] = value?.split(".") ?? []
  const proof = purpose === "mix" ? mix : transfer
  return cart === id && !extra.length && proof && /^[a-f0-9]{64}$/.test(proof)
    ? { "x-shopping-proof": proof } : {}
}
