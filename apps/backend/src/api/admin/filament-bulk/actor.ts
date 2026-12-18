import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"

export function filamentAdminActor(req: AuthenticatedMedusaRequest) {
  return req.auth_context?.actor_type === "user" ? req.auth_context.actor_id : undefined
}
