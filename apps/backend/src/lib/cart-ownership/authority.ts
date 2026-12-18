import { createHash, timingSafeEqual } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

export type Purpose = "mix" | "transfer"
export type Authority = { id: string; actor?: string; digest?: string; channels: string[] }
export const hash = (value: string) => createHash("sha256").update(value).digest("hex")
export const proofDigest = (value: unknown) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? hash(value) : undefined
export const db = (scope: MedusaContainer) => scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
export const deny = (): never => { throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cart not found.") }

export function validGrant(grant: { mix_digest: string; transfer_digest: string; retired_at: unknown; expires_at: Date; created_at: Date } | undefined,
  purpose: Purpose, digest: string | undefined, now = Date.now()) {
  const expected = grant?.[purpose === "mix" ? "mix_digest" : "transfer_digest"]
  return !!(grant && !grant.retired_at && new Date(grant.expires_at).getTime() > now &&
    (purpose !== "transfer" || new Date(grant.created_at).getTime() + 3600000 > now) &&
    expected && digest && /^[a-f0-9]{64}$/.test(expected) && /^[a-f0-9]{64}$/.test(digest) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(digest)))
}

export async function retire(scope: MedusaContainer, id: string) {
  await db(scope)("shopping_cart_grant").where({cart_id: id}).whereNull("retired_at")
    .update({ retired_at: new Date(), mix_digest: "", transfer_digest: "" })
}

// Only a successful, newly confirmed mix can extend its own active session.
// Never extend transfer authority or revive an expired session. Hard cap: two hours.
async function renewMix(connection: ReturnType<typeof db>, id: string, digest: string) {
  await connection("shopping_cart_grant").where({ cart_id: id, mix_digest: digest })
    .whereNull("retired_at").where("expires_at", ">", connection.fn.now())
    .update({ expires_at: connection.raw("least(created_at + interval '2 hours', now() + interval '1 hour')") })
}

// An already-confirmed retry must remain successful if an admin changes the offer
// between the first response and the retry. The caller must first check cart authority.
export function mixSelectionHash(items: Array<{ variant_id: string; quantity: number }>) {
  return hash(JSON.stringify(items.map(({ variant_id, quantity }) => [variant_id, quantity]).sort()))
}
export async function isConfirmedMix(
  scope: MedusaContainer, key: { cart_id: string; operation_id: string }, selectionHash: string,
) {
  const receipt = await db(scope)("shopping_cart_operation").where(key).first()
  if (!receipt) return false
  if (receipt.selection_hash !== selectionHash || !receipt.confirmed_at) return deny()
  return true
}

// Keep the operation receipt and any bounded extension in one local transaction.
// The surrounding Medusa workflow remains responsible for cart compensation.
export async function confirmOperation(scope: MedusaContainer, input: Authority & { operation: string }) {
  await db(scope).transaction(async (tx) => {
    const count = await tx("shopping_cart_operation")
      .where({ cart_id: input.id, operation_id: input.operation })
      .whereNull("confirmed_at").update({ confirmed_at: tx.fn.now() })
    if (count !== 1) throw new Error("Could not confirm cart operation")
    if (!input.actor && input.digest) await renewMix(tx, input.id, input.digest)
  })
}

// The workflow must recheck inside the lock even when a route also preflights.
export async function checkOwner(scope: MedusaContainer, auth: Authority, purpose: Purpose) {
  const cart = await scope.resolve(Modules.CART).retrieveCart(auth.id)
  if (cart.completed_at || !cart.sales_channel_id || !auth.channels.includes(cart.sales_channel_id)) return deny()
  if (purpose === "transfer" && !auth.actor) return deny()
  if (cart.customer_id) {
    const customer = await scope.resolve(Modules.CUSTOMER).retrieveCustomer(cart.customer_id)
    if (customer.has_account === true) {
      if (auth.actor !== cart.customer_id) return deny()
      return cart
    }
    if (customer.has_account !== false || customer.metadata?.merged_into_customer_id) return deny()
  }
  if (purpose === "mix" && auth.actor) return deny()
  const grant = await db(scope)("shopping_cart_grant").where({ cart_id: cart.id }).first()
  if (!validGrant(grant, purpose, auth.digest)) return deny()
  return cart
}
