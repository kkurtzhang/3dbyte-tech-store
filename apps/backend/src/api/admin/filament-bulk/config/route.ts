import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import {
  readFilamentBulkSelection,
  saveFilamentBulkSelection,
  SaveFilamentSelectionSchema,
} from "../../../../lib/filament-bulk/config"

import { filamentAdminActor } from "../actor"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  if (!filamentAdminActor(req)) return res.status(401).json({ message: "Admin sign-in is required." })
  return res.json(await readFilamentBulkSelection(req.scope))
}

export async function POST(
  req: AuthenticatedMedusaRequest<z.infer<typeof SaveFilamentSelectionSchema>>,
  res: MedusaResponse,
) {
  res.setHeader("Cache-Control", "no-store")
  const admin = filamentAdminActor(req)
  if (!admin) return res.status(401).json({ message: "Admin sign-in is required." })

  const updated = await saveFilamentBulkSelection(req.scope, req.validatedBody, admin)
  if (!updated) return res.status(409).json({ message: "Another admin changed the selection. Reload it before saving." })
  return res.json(updated)
}
