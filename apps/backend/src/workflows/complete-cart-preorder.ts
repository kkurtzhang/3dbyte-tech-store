import {
  acquireLockStep,
  completeCartWorkflow,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows";
import {
  createWorkflow,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { createPreordersStep } from "./steps/create-preorders";
import {
  retrievePreorderItemIdsStep,
  RetrievePreorderItemIdsStepInput,
} from "./steps/retrieve-preorder-items";

type WorkflowInput = {
  cart_id: string;
  lock_owner_id: string;
};

export const completeCartPreorderWorkflow = createWorkflow(
  "complete-cart-preorder",
  (input: WorkflowInput) => {
    // Each request must hold its own lock through order creation.
    acquireLockStep({
      key: input.cart_id,
      ownerId: input.lock_owner_id,
      timeout: 2,
      ttl: 10,
    });

    const { id } = completeCartWorkflow.runAsStep({
      input: {
        id: input.cart_id,
      },
    });

    const { data: preorders } = useQueryGraphStep({
      entity: "preorder",
      fields: ["id"],
      filters: {
        order_id: id,
      },
    });

    const { data: line_items } = useQueryGraphStep({
      entity: "line_item",
      fields: ["variant.*", "variant.preorder_variant.*"],
      filters: {
        cart_id: input.cart_id,
      },
    }).config({ name: "retrieve-line-items" });

    const preorderItemIds = retrievePreorderItemIdsStep({
      line_items,
    } as unknown as RetrievePreorderItemIdsStepInput);

    when(
      { preorders, preorderItemIds },
      (data) => data.preorders.length === 0 && data.preorderItemIds.length > 0,
    ).then(() => {
      createPreordersStep({
        preorder_variant_ids: preorderItemIds,
        order_id: id,
      });
    });

    const { data: orders } = useQueryGraphStep({
      entity: "order",
      fields: [
        "*",
        "items.*",
        "items.variant.*",
        "items.variant.preorder_variant.*",
        "shipping_address.*",
        "billing_address.*",
        "payment_collections.*",
        "shipping_methods.*",
      ],
      filters: {
        id,
      },
    }).config({ name: "retrieve-order" });

    releaseLockStep({
      key: input.cart_id,
      ownerId: input.lock_owner_id,
    });

    return new WorkflowResponse({
      order: orders[0] ?? { id },
      order_id: id,
    });
  },
);
