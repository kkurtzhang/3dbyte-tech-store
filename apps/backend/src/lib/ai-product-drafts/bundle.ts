import {
  ProductResearchPacketV3Schema,
  type ProductResearchPacketV3,
} from "./schemas"

// Only the two inventory-based sentence forms are eligible for the bundle pilot.
// This excludes specifications, compatibility and promotions inferred by a model.
export function bundleErrors(packet: ProductResearchPacketV3): string[] {
  const {
    bundle,
    classification,
    product_id,
    product_handle,
    product_input,
    draft_content: copy,
  } = packet
  if (classification.kind !== "bundle")
    return bundle ? ["Unexpected bundle snapshot."] : []
  if (
    !bundle ||
    !product_id ||
    !product_handle ||
    packet.requested_operation !== "enrich"
  )
    return [
      "Bundles require an existing product, handle and membership snapshot.",
    ]
  const errors: string[] = []
  const ids = bundle.items.map((item) => item.product_id)
  if (new Set(ids).size !== ids.length || ids.includes(product_id))
    errors.push("Invalid bundle membership.")
  const parts = bundle.items.map((item) => item.quantity + " × " + item.title)
  const contents =
    parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1]
  const title = product_input.product_name
  const allowed = [
    title + " includes " + contents + ".",
    title + " contains " + contents + ".",
  ]
  if (
    !allowed.includes(copy.short_description) ||
    packet.facts.length ||
    copy.feature_bullets.length ||
    copy.seo_description ||
    copy.seo_title ||
    copy.ai_search_keywords.length ||
    packet.related_content_suggestions.length
  )
    errors.push("Only a factual bundle contents description can be proposed.")
  const source = packet.sources[0]
  if (
    packet.sources.length !== 1 ||
    source?.source_type !== "official_product_page" ||
    ![
      "https://store.staging.3dbytetech.com.au",
      "https://store.3dbytetech.com.au",
    ].some(
      (origin) => source?.url === origin + "/products/" + product_handle
    ) ||
    ![classification, ...packet.content_evidence].every(
      (e) =>
        e.source_ids.length === 1 &&
        e.source_ids[0] === source?.id &&
        e.evidence_excerpt === parts.join(", ")
    )
  )
    errors.push(
      "Bundle evidence must identify the exact store listing and all included quantities."
    )
  return errors
}

type Container = { resolve: (key: string) => unknown }
type Draft = {
  raw_packet?: unknown
  product_id?: unknown
  product_handle?: unknown
  resolved_operation?: unknown
}
type Product = { id: string; title: string; handle: string }
type LiveBundle = {
  id: string
  product: Product
  items: { product: Product; quantity: number }[]
}

export async function checkBundle(container: Container, draft: Draft) {
  const raw = draft.raw_packet as
    | { classification?: { kind?: unknown }; bundle?: unknown }
    | undefined
  if (raw?.classification?.kind !== "bundle" && !raw?.bundle) return false
  const packet = ProductResearchPacketV3Schema.parse(raw)
  const snapshot = packet.bundle
  if (
    !snapshot ||
    bundleErrors(packet).length ||
    draft.resolved_operation !== "enrich" ||
    draft.product_id !== packet.product_id ||
    draft.product_handle !== packet.product_handle
  )
    throw Error("Bundle target or evidence is invalid.")
  const query = container.resolve("query") as {
    graph: (args: unknown) => Promise<{ data: LiveBundle[] }>
  }
  const { data } = await query.graph({
    entity: "bundle",
    filters: { id: snapshot.id },
    fields: [
      "id",
      "product.id",
      "product.title",
      "product.handle",
      "items.quantity",
      "items.product.id",
      "items.product.title",
    ],
  })
  const live = data[0]
  if (
    data.length !== 1 ||
    live?.id !== snapshot.id ||
    live.product?.id !== packet.product_id ||
    live.product.handle !== packet.product_handle ||
    live.product.title !== packet.product_input.product_name ||
    live.items?.length !== snapshot.items.length ||
    !snapshot.items.every((i) =>
      live.items.some(
        (row) =>
          row.product?.id === i.product_id &&
          row.product.title === i.title &&
          row.quantity === i.quantity
      )
    )
  )
    throw Error("Bundle contents changed. Refresh the evidence before review.")
  return true
}

export function checkBundleTargets(targets: Record<string, unknown>) {
  if (
    targets.medusa_metadata !== false ||
    targets.product_document_drafts !== false ||
    targets.strapi_description_draft !== true
  )
    throw Error(
      "Only an unpublished Strapi description is allowed for bundles."
    )
}
