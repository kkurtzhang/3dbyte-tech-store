import { hash, validGrant, proofDigest, checkOwner } from "../authority"
import { Modules } from "@medusajs/framework/utils"

const grant = {
  mix_digest: hash("synthetic mix"), transfer_digest: hash("synthetic transfer"),
  created_at: new Date(0), retired_at: null, expires_at: new Date(10000),
}

test("only a live, matching purpose is valid; expiration is exclusive", () => {
  expect(validGrant(grant, "mix", grant.mix_digest, 9999)).toBe(true)
  expect(validGrant(grant, "transfer", grant.transfer_digest, 9999)).toBe(true)
  expect(validGrant(grant, "mix", grant.transfer_digest, 9999)).toBe(false)
  expect(validGrant(grant, "mix", undefined, 9999)).toBe(false)
  expect(validGrant(undefined, "mix", grant.mix_digest, 9999)).toBe(false)
  expect(validGrant(grant, "mix", hash("other cart"), 9999)).toBe(false)
  expect(validGrant(grant, "mix", grant.mix_digest, 10000)).toBe(false)
  expect(validGrant({ ...grant, retired_at: new Date() }, "mix", grant.mix_digest, 0)).toBe(false)
  const renewed = { ...grant, expires_at: new Date(7200000) }
  expect(validGrant(renewed, "mix", grant.mix_digest, 3600000)).toBe(true)
  expect(validGrant(renewed, "transfer", grant.transfer_digest, 3600000)).toBe(false)
  expect(validGrant(renewed, "mix", grant.mix_digest, 7200000)).toBe(false)
  expect(proofDigest(undefined)).toBeUndefined()
})

test("only the authenticated owner may keep using an open assigned cart", async () => {
  const cart = { id: "cart_existing", customer_id: "member", sales_channel_id: "channel", completed_at: null as Date | null }
  const scope = { resolve: (module: string) => module === Modules.CART
    ? { retrieveCart: async () => cart } : { retrieveCustomer: async () => ({ has_account: true }) } }
  const auth = { id: cart.id, channels: ["channel"], actor: "member" }
  expect(await checkOwner(scope as never, auth, "mix")).toEqual(cart)
  for (const actor of [undefined, "different"]) {
    await expect(checkOwner(scope as never, { ...auth, actor }, "mix")).rejects.toThrow("Cart not found")
  }
  cart.completed_at = new Date()
  await expect(checkOwner(scope as never, auth, "transfer")).rejects.toThrow("Cart not found")
})
