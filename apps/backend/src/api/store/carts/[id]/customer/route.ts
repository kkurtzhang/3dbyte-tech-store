import { randomUUID } from "node:crypto";
import { proofDigest } from "../../../../../lib/cart-ownership/authority";
import { MedusaRequest, MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";
import { handoffShoppingCartWorkflow } from "../../../../../workflows/handoff-shopping-cart";

type CustomerRecord = {
  email?: string | null;
  id: string;
  has_account: boolean;
};

const getCustomerId = (req: MedusaRequest): string | undefined =>
  (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id;

export async function POST(
  req: MedusaStoreRequest,
  res: MedusaResponse,
): Promise<void> {
  const customerId = getCustomerId(req);
  const cartId = req.params.id;

  if (!customerId) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  if (!cartId) {
    res.status(400).json({ message: "Cart id is required" });
    return;
  }

  const customerModule = req.scope.resolve<{
    retrieveCustomer: (id: string) => Promise<CustomerRecord>;
  }>(Modules.CUSTOMER);
  const customer = await customerModule.retrieveCustomer(customerId);

  if (!customer?.email || !customer.has_account || customer.id !== customerId) {
    res.status(400).json({ message: "Customer email is required" });
    return;
  }

  // Keep validation and the standard customer transfer under the same cart lock.
  await handoffShoppingCartWorkflow(req.scope).run({
    input: {
      id: cartId, actor: customer.id, lockOwner: randomUUID(),
      channels: req.publishable_key_context?.sales_channel_ids ?? [],
      digest: proofDigest(req.headers["x-shopping-proof"]),
    },
  });
  const cart = await req.scope.resolve(Modules.CART).retrieveCart(cartId);
  res.json({ cart });
}
