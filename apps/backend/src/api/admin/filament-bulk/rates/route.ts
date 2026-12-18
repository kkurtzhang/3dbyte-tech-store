import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { readFilamentRates, saveFilamentRates, SaveFilamentRatesSchema } from "../../../../lib/filament-bulk/rates"
import { filamentAdminActor } from "../actor"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  if (!filamentAdminActor(req)) return res.status(401).json({ message: "Admin sign-in is required." })
  return res.json(await readFilamentRates(req.scope))
}

export async function POST(
  req: AuthenticatedMedusaRequest<z.infer<typeof SaveFilamentRatesSchema>>,
  res: MedusaResponse,
) {
  res.setHeader("Cache-Control", "no-store")
  if (!filamentAdminActor(req)) return res.status(401).json({ message: "Admin sign-in is required." })

  const result = await saveFilamentRates(req.scope, req.validatedBody)
  if (!result) return res.status(409).json({ message: "The promotion rates changed or are not configured. Reload them before saving." })
  return res.json(result)
}
