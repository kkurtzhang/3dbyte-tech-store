import type { Query } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

// This runs inside refreshCartItemsWorkflow's cart lock, the same lock the native
// payment-collection creation workflow takes. Never refresh an already quoted
// cart from this path, including if a concurrent checkout created the quote.
refreshCartItemsWorkflow.hooks.setPricingContext(async ({ additional_data, cart_id }, { container }) => {
  if (additional_data?.filament_price_review !== true) {
    return new StepResponse({})
  }

  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const { data: [current] } = await query.graph({
    entity: "cart",
    fields: ["id", "completed_at", "payment_collection.id"],
    filters: { id: cart_id },
  })
  if (!current || current.completed_at || current.payment_collection?.id) {
    throw new MedusaError(MedusaError.Types.CONFLICT,
      "Checkout pricing was already prepared. Refresh checkout before continuing.")
  }
  return new StepResponse({})
})
