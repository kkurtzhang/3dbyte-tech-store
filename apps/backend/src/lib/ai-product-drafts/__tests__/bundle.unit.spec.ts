import { ProductResearchPacketV3Schema } from "../schemas"
import { normalizeV3 } from "../normalizer-v3"
import { checkBundle, checkBundleTargets } from "../bundle"
import { readFileSync } from "fs"
import { resolve } from "path"
import { POST as preview } from "../../../api/integrations/hermes/product-drafts/preview/route"
import { POST as intake } from "../../../api/integrations/hermes/product-drafts/route"
import { POST as approve } from "../../../api/admin/ai-product-drafts/[id]/approve/route"
import { POST as runImport } from "../../../api/admin/ai-product-drafts/[id]/import/route"
import { draftReviewHash } from "../quality"

const sample = JSON.parse(
  readFileSync(
    resolve(
      __dirname,
      "../../../../../../docs/hermes/fixtures/product-research-packet.v3.example.json"
    ),
    "utf8"
  )
)
const items = [
  { product_id: "prod_a", title: "Controller", quantity: 1 },
  { product_id: "prod_b", title: "Motor", quantity: 2 },
]
const evidence = {
  source_ids: ["listing"],
  confidence: 1,
  warning: "",
  evidence_excerpt: "1 × Controller, 2 × Motor",
}
const raw = {
  ...sample,
  requested_operation: "enrich",
  product_id: "prod_parent",
  product_handle: "pack",
  bundle: { id: "bundle_1", items },
  product_input: { ...sample.product_input, product_name: "Pack" },
  classification: { ...evidence, kind: "bundle" },
  facts: [],
  sources: [
    {
      ...sample.sources[0],
      id: "listing",
      source_type: "official_product_page",
      title: "Pack",
      url: "https://store.staging.3dbytetech.com.au/products/pack",
    },
  ],
  draft_content: {
    short_description: "Pack includes 1 × Controller and 2 × Motor.",
    feature_bullets: [],
    seo_title: "",
    seo_description: "",
    ai_search_keywords: [],
  },
  content_evidence: [{ ...evidence, field: "short_description" }],
  related_content_suggestions: [],
}
const current = {
  id: "bundle_1",
  product: { id: "prod_parent", handle: "pack", title: "Pack" },
  items: items
    .map((i) => ({
      quantity: i.quantity,
      product: { id: i.product_id, title: i.title },
    }))
    .reverse(),
}
const container = (row: unknown) => ({
  resolve: () => ({ graph: async () => ({ data: [row] }) }),
})
const target = {
  product_id: "prod_parent",
  product_handle: "pack",
  resolved_operation: "enrich",
  raw_packet: raw,
}
const targets = {
  medusa_metadata: false,
  strapi_description_draft: true,
  product_document_drafts: false,
}

test("an exact bundle can propose copy only", async () => {
  const packet = ProductResearchPacketV3Schema.parse(raw)
  const { quality, draft } = normalizeV3(packet)
  expect(quality.can_approve).toBe(true)
  expect(quality.supported_facts).toBe(2)
  expect(draft.metadata).toEqual({})
  expect(draft.product_document_suggestions).toEqual([])
  await expect(checkBundle(container(current), target)).resolves.toBe(true)
  expect(() => checkBundleTargets(targets)).not.toThrow()
  for (const key of Object.keys(targets))
    expect(() =>
      checkBundleTargets({
        ...targets,
        [key]: !targets[key as keyof typeof targets],
      })
    ).toThrow()
})
test("reject retargeting and changed contents", async () => {
  for (const row of [
    { ...current, id: "wrong" },
    { ...current, items: [] },
    { ...current, items: [current.items[0], current.items[0]] },
    {
      ...current,
      items: [current.items[0], { ...current.items[1], quantity: 2 }],
    },
    { ...current, product: { ...current.product, title: "Renamed" } },
  ]) {
    await expect(checkBundle(container(row), target)).rejects.toThrow()
  }
  for (const change of [
    { resolved_operation: "create" },
    { product_id: "other" },
    { product_handle: "other" },
  ])
    await expect(
      checkBundle(container(current), { ...target, ...change })
    ).rejects.toThrow()
})
test("invalid bundle packets cannot be approved", () => {
  for (const change of [
    { bundle: undefined },
    { requested_operation: "create" },
    { product_id: "" },
    { facts: sample.facts },
    { bundle: { ...raw.bundle, items: [items[0], items[0]] } },
    { content_evidence: [] },
    { classification: { ...raw.classification, confidence: 0.5 } },
    {
      draft_content: {
        ...raw.draft_content,
        short_description: "Pack includes 1 × Motor.",
      },
    },
  ]) {
    const result = ProductResearchPacketV3Schema.safeParse({
      ...raw,
      ...change,
    })
    if (result.success)
      expect(normalizeV3(result.data).quality.can_approve).toBe(false)
  }
})

test("preview, authenticated idempotent intake, human review and draft-only import", async () => {
  const token = process.env.HERMES_PRODUCT_DRAFT_TOKEN
  process.env.HERMES_PRODUCT_DRAFT_TOKEN = "test-only"
  try {
    const packet = process.env.BUNDLE_SAMPLE
      ? JSON.parse(readFileSync(process.env.BUNDLE_SAMPLE, "utf8")).packet
      : raw
    const product = {
      id: packet.product_id,
      title: packet.product_input.product_name,
      handle: packet.product_handle,
      metadata: {},
    }
    const live = {
      id: packet.bundle.id,
      product,
      items: packet.bundle.items.map(
        (i: { product_id: string; title: string; quantity: number }) => ({
          product: { id: i.product_id, title: i.title },
          quantity: i.quantity,
        })
      ),
    }
    const write = jest.fn()
    let draft: Record<string, unknown> | undefined
    const module = {
      listAiProductDrafts: async () => (draft ? [draft] : []),
      createAiProductDrafts: jest.fn(
        async (input) => (draft = { id: "draft_1", ...input })
      ),
      updateAiProductDrafts: jest.fn(
        async (input) => (draft = { ...draft, ...input })
      ),
      createAiProductDraftEvents: jest.fn(),
      listAiProductDraftEvents: async () => [],
      createNotifications: jest.fn(),
      warn: jest.fn(),
      listProducts: async () => [product],
      graph: async ({ entity }: { entity: string }) => ({
        data: entity === "bundle" ? [live] : [product],
      }),
      fillEmptyBundleDescription: write,
      execute: async (_key: string, job: () => Promise<unknown>) => job(),
    }
    const req = {
      scope: { resolve: () => module },
      params: { id: "draft_1" },
      body: packet,
      auth_context: { actor_id: "reviewer" },
      headers: { "x-3db-hermes-product-draft-token": "test-only" },
    }
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() }
    await preview({ ...req, headers: {} } as never, res as never)
    expect(res.status).toHaveBeenLastCalledWith(401)
    await preview(req as never, res as never)
    expect(res.json).toHaveBeenLastCalledWith(
      expect.objectContaining({ preview: true })
    )
    expect(module.createAiProductDrafts).not.toHaveBeenCalled()
    await intake(req as never, res as never)
    expect(draft).toMatchObject({
      status: "needs_review",
      resolved_operation: "enrich",
      proposed_changes: [],
    })
    await intake(req as never, res as never)
    expect(module.createAiProductDrafts).toHaveBeenCalledTimes(1)
    expect(module.createNotifications).toHaveBeenCalledTimes(1)
    await runImport(req as never, res as never)
    expect(write).not.toHaveBeenCalled()
    req.body = {
      review_hash: draftReviewHash(draft!),
      review_acknowledged: true,
      import_targets: { ...targets, medusa_metadata: true },
    }
    await approve(req as never, res as never)
    expect(res.status).toHaveBeenLastCalledWith(409)
    req.body.import_targets = targets
    await approve(req as never, res as never)
    expect(draft).toMatchObject({ status: "approved", approved_by: "reviewer" })
    live.items[0].quantity++
    await runImport(req as never, res as never)
    expect(write).not.toHaveBeenCalled()
    live.items[0].quantity--
    await runImport(req as never, res as never)
    expect(write).toHaveBeenCalledWith(
      product.id,
      product.handle,
      packet.draft_content.short_description
    )
    expect(draft).toMatchObject({ status: "imported" })
  } finally {
    if (token === undefined) delete process.env.HERMES_PRODUCT_DRAFT_TOKEN
    else process.env.HERMES_PRODUCT_DRAFT_TOKEN = token
  }
})
