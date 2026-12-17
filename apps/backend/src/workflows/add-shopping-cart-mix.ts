import { createStep, createWorkflow, StepResponse, WorkflowResponse, when } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep, addToCartWorkflow } from "@medusajs/medusa/core-flows"
import { checkOwner, db, deny, hash, confirmOperation, type Authority } from "../lib/cart-ownership/authority"

type AddMix = Authority & {
  lockOwner: string
  operation: string
  items: { variant_id: string; quantity: number; metadata: Record<string, unknown> }[]
}
const reserve = createStep("reserve-shopping-cart-mix", async (input: AddMix, { container }) => {
  const cart = await checkOwner(container, input, "mix")
  if (cart.currency_code !== "aud") return deny()
  const key = { cart_id: input.id, operation_id: input.operation }
  const selection_hash = hash(JSON.stringify(input.items.map(({ variant_id, quantity }) => [variant_id, quantity]).sort()))
  const connection = db(container)
  const receipt = await connection("shopping_cart_operation").where(key).first()
  if (receipt) {
    if (receipt.selection_hash !== selection_hash || !receipt.confirmed_at) return deny()
    return new StepResponse<boolean, typeof key | null>(false, null)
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
