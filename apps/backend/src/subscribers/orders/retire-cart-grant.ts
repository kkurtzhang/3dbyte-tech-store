import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { db, retire } from "../../lib/cart-ownership/authority"

// completed_at is the synchronous gate under the native completion lock.
// Erase even the inactive digests after commit, including webhook-first orders.
export default async function retireCompletedCartGrant({ event, container }: SubscriberArgs<{ id: string }>) {
  const link = await db(container)("order_cart").where({ order_id: event.data.id }).whereNull("deleted_at").first()
  if (link?.cart_id) await retire(container, link.cart_id)
}
export const config: SubscriberConfig = { event: "order.placed" }
