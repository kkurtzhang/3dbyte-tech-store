import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { checkBundle } from "../../../../../lib/ai-product-drafts/bundle"
import { normalizeV3 } from "../../../../../lib/ai-product-drafts/normalizer-v3"
import { ProductResearchPacketV3Schema } from "../../../../../lib/ai-product-drafts/schemas"
import {
  authorizeHermesProductDraftRequest,
  isHermesProductDraftPayloadTooLarge,
} from "../../../../../lib/ai-product-drafts/security"

// Separate path so older deployments cannot mistake a preview for an intake.
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!authorizeHermesProductDraftRequest(req, res)) return
  if (isHermesProductDraftPayloadTooLarge(req.body))
    return res.status(413).json({ error: "Packet too large" })
  const result = ProductResearchPacketV3Schema.safeParse(req.body)
  if (!result.success || result.data.classification.kind !== "bundle")
    return res.status(422).json({ error: "Expected a v3 bundle packet" })
  const packet = result.data
  const { quality } = normalizeV3(packet)
  if (!quality.can_approve) return res.status(422).json({ quality })
  try {
    await checkBundle(req.scope, {
      raw_packet: packet,
      product_id: packet.product_id,
      product_handle: packet.product_handle,
      resolved_operation: packet.requested_operation,
    })
  } catch {
    return res
      .status(409)
      .json({ error: "Refresh bundle identity and contents" })
  }
  return res.json({ preview: true, request_id: packet.request_id, quality })
}
