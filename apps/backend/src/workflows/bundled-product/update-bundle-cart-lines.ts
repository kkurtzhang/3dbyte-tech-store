import type { ConfirmVariantInventoryWorkflowInputDTO } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import {
  createWorkflow,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import {
  confirmVariantInventoryWorkflow,
  refreshCartItemsWorkflow,
  updateLineItemsStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows";
import { planBundleCartInventory } from "./utils/bundle-cart-inventory-plan";

type Input = {
  cart: {
    id: string;
    sales_channel_id?: string | null;
    items?: ({ id: string; variant_id?: string | null; quantity: number } | null)[] | null;
  };
  updates: {
    selector: { id: string };
    data: { quantity: number; metadata: Record<string, unknown> };
  }[];
};

// Call under the parent cart lock. Validate the whole change before writing
// any component; the shared Medusa refresh keeps taxes, promos and totals aligned.
export const updateBundleCartLinesWorkflow = createWorkflow(
  "update-bundle-cart-lines",
  ({ cart, updates }: Input) => {
    const inventoryPlan = transform({ cart, updates }, ({ cart, updates }) => {
      if (!cart.sales_channel_id) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "The cart needs a sales channel before updating this bundle.",
        );
      }
      return {
        sales_channel_id: cart.sales_channel_id,
        items: planBundleCartInventory(
          (cart.items ?? []).filter((item) => item != null),
          updates,
        ),
      };
    });
    const { items, sales_channel_id } = inventoryPlan;
    const ids = transform(items, (items) =>
      items.map(({ variant_id }) => variant_id),
    );
    const { data: variants } = useQueryGraphStep({
      entity: "variant",
      fields: [
        "id",
        "manage_inventory",
        "allow_backorder",
        "inventory_items.inventory_item_id",
        "inventory_items.variant_id",
        "inventory_items.required_quantity",
        "inventory_items.inventory.requires_shipping",
        "inventory_items.inventory.location_levels.location_id",
        "inventory_items.inventory.location_levels.stocked_quantity",
        "inventory_items.inventory.location_levels.reserved_quantity",
        "inventory_items.inventory.location_levels.raw_stocked_quantity",
        "inventory_items.inventory.location_levels.raw_reserved_quantity",
        "inventory_items.inventory.location_levels.stock_locations.id",
        "inventory_items.inventory.location_levels.stock_locations.sales_channels.id",
      ],
      filters: { id: ids },
      options: { throwIfKeyNotFound: true },
    });

    confirmVariantInventoryWorkflow.runAsStep({
      input: {
        sales_channel_id,
        // Medusa's graph types don't describe the nested inventory links.
        variants:
          variants as unknown as ConfirmVariantInventoryWorkflowInputDTO["variants"],
        items,
      },
    });

    updateLineItemsStep({ id: cart.id, items: updates });
    refreshCartItemsWorkflow.runAsStep({ input: { cart_id: cart.id } });

    return new WorkflowResponse(undefined);
  },
);
