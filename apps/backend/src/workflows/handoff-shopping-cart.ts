import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep, transferCartCustomerWorkflow } from "@medusajs/medusa/core-flows"
import { checkOwner, retire, type Authority } from "../lib/cart-ownership/authority"

type Handoff = Authority & { actor: string; lockOwner: string }
const requireGuestOrOwner = createStep("require-shopping-cart-handoff", async (input: Handoff, { container }) => {
  await checkOwner(container, input, "transfer")
  return new StepResponse({ id: input.id, customer_id: input.actor })
})
const retireGrant = createStep("retire-transferred-cart-grant", async (id: string, { container }) => {
  await retire(container, id)
  return new StepResponse(undefined)
})

// Validation and native transfer share the outer lock. No saved cart is merged or deleted.
export const handoffShoppingCartWorkflow = createWorkflow("handoff-shopping-cart", (input: Handoff) => {
  acquireLockStep({ key: input.id, ownerId: input.lockOwner, timeout: 2, ttl: 120 })
  const target = requireGuestOrOwner(input)
  transferCartCustomerWorkflow.runAsStep({ input: target })
  retireGrant(input.id)
  releaseLockStep({ key: input.id, ownerId: input.lockOwner })
  return new WorkflowResponse(undefined)
})
