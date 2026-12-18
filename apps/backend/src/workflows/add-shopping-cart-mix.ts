import { createStep, createWorkflow, StepResponse, WorkflowResponse, when } from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"
import { resolveFilamentBulkConfig } from "../lib/filament-bulk/config"
import { acquireLockStep, releaseLockStep, addToCartWorkflow } from "@medusajs/medusa/core-flows"
import { checkOwner, db, deny, confirmOperation, isConfirmedMix, mixSelectionHash, type Authority } from "../lib/cart-ownership/authority"

type AddMix = Authority & {
  lockOwner: string
  operation: string
  items: { variant_id: string; quantity: number; metadata: Record<string, unknown> }[]
}
const reserve = createStep("reserve-shopping-cart-mix", async (input: AddMix, { container }) => {
  const cart = await checkOwner(container, input, "mix")
  if (cart.currency_code !== "aud") return deny()
  const key = { cart_id: input.id, operation_id: input.operation }
  const selection_hash = mixSelectionHash(input.items)
  const connection = db(container)
  if (await isConfirmedMix(container, key, selection_hash)) {
    return new StepResponse<boolean, typeof key | null>(false, null)
  }
  const config = await resolveFilamentBulkConfig(container)
  if (!config || input.items.some(item => !config.variantProducts.has(item.variant_id))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "One or more rolls are no longer eligible.")
  }
  await connection("shopping_cart_operation").insert({ ...key, selection_hash })
  return new StepResponse<boolean, typeof key | null>(true, key)
}, async (key: { cart_id: string; operation_id: string } | null | undefined, { container }) => {
  if (key) await db(container)("shopping_cart_operation").where(key).whereNull("confirmed_at").delete()
})
const confirm = createStep("confirm-shopping-cart-mix", async (input: AddMix, { container }) => {
  await confirmOperation(container, input)
  return new StepResponse(undefined)
})
export const addShoppingCartMix = createWorkflow("add-shopping-cart-mix", (input: AddMix) => {
  acquireLockStep({ key: input.id, ownerId: input.lockOwner, timeout: 2, ttl: 120 })
  const add = reserve(input)
  when("new-mix-selection", { add }, ({ add }) => add).then(() => {
    addToCartWorkflow.runAsStep({ input: { cart_id: input.id, items: input.items } })
    confirm(input)
  })
  releaseLockStep({ key: input.id, ownerId: input.lockOwner })
  return new WorkflowResponse(undefined)
})
