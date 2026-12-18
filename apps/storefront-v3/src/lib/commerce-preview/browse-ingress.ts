import { isCommerceReviewIngress } from "./review-ingress"

// Used only by the preview's two explicit App Router handlers. No general proxy.
const SITE = "https://commerce-preview.3dbytetech.com.au"
const UNPRICED_PRODUCT_FIELDS = "id,handle,title,thumbnail,*variants,*bundle"
const PRICED_PRODUCT_FIELDS = UNPRICED_PRODUCT_FIELDS + ",*variants.calculated_price,*variants.prices"
const PRODUCT_PARAMS = new Set(["q", "limit", "fields", "region_id", "country_code", "currency_code"])
const SEARCH_PARAMS = new Set(["q", "limit", "offset", "facets", "filter"])
const MAX_SEARCH_BYTES = 8192

type Env = Readonly<Record<string, string | undefined>>
type Transport = typeof fetch

function jsonError(status: number, message: string) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "private, no-store" } })
}

export function isPreviewBrowseIngress(env: Env) {
  return env.APP_ENV === "commerce-preview" && env.COMMERCE_PREVIEW_BROWSE_INGRESS === "true"
}

// Reads permit only the fixture, catalogue pages and local shell assets. All
// Server Action writes, including default cart/account actions, remain off.
const pages = new Set(["/", "/shop", "/search", "/products/commerce-preview-smoke"])
const assets = [
  /^\/_next\/static\/[a-zA-Z0-9_./-]+$/,
  /^\/brand\/(?:logos|social)\/[a-zA-Z0-9-]+\.(?:png|svg)$/,
  /^\/favicons\/[a-zA-Z0-9.-]+$/,
]
export function previewBrowseRequestAllowed(path: string, method: string, imageSource?: string | null) {
  if (path.split("/").some(segment => segment === "." || segment === "..")) return false
  if (path === "/indexes/preview_products/search") return method === "POST"
  if (path === "/store/products") return method === "GET"
  if (method !== "GET" && method !== "HEAD") return false
  const normalized = path === "/" ? path : path.replace(/\/$/, "")
  return pages.has(normalized) || path === "/favicon.ico" ||
    assets.some(pattern => pattern.test(path)) ||
    (path === "/_next/image" && typeof imageSource === "string" &&
      /^\/brand\/logos\/[a-zA-Z0-9-]+\.png$/.test(imageSource))
}

async function requestUpstream(url: URL, init: RequestInit, send: Transport) {
  try {
    const result = await send(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    })
    if (!result.ok || !result.headers.get("content-type")?.startsWith("application/json")) {
      return jsonError(502, "Preview catalogue is unavailable")
    }
    return new Response(result.body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return jsonError(502, "Preview catalogue is unavailable")
  }
}

// Keep this projection in step with the browser autocomplete component.
export async function previewProducts(request: Request, env: Env, send: Transport = fetch) {
  if (!isPreviewBrowseIngress(env) && !isCommerceReviewIngress(env)) return jsonError(404, "Not found")
  if (request.method !== "GET") return jsonError(405, "Method not allowed")
  const incoming = new URL(request.url).searchParams
  let valid = true
  incoming.forEach((_value, name) => {
    if (!PRODUCT_PARAMS.has(name) || incoming.getAll(name).length !== 1) valid = false
  })
  if (!valid) return jsonError(400, "Invalid preview product query")
  const q = incoming.get("q")?.trim()
  const region = incoming.get("region_id")
  const country = incoming.get("country_code")
  const currency = incoming.get("currency_code")
  if (!q || q.length > 100 || (region !== null && !/^reg_[A-Za-z0-9]{4,64}$/.test(region)) ||
      (country !== null && country.toLowerCase() !== "au") ||
      (currency !== null && currency.toLowerCase() !== "aud")) {
    return jsonError(400, "Invalid preview product query")
  }
  const key = env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  if (!key || env.MEDUSA_SERVER_BACKEND_URL !== "http://medusa:9000") {
    return jsonError(503, "Preview catalogue is not configured")
  }
  const url = new URL("http://medusa:9000/store/products")
  // A fresh browser may not have a region cookie. Medusa requires a region
  // to expand calculated prices; keep autocomplete readable without guessing it.
  url.search = new URLSearchParams({
    q, limit: "6", fields: region ? PRICED_PRODUCT_FIELDS : UNPRICED_PRODUCT_FIELDS,
    ...(region ? {
      region_id: region,
      ...(country ? { country_code: "au" } : {}),
      // Medusa derives currency from the region and rejects a currency_code query field.
    } : {}),
  }).toString()
  return requestUpstream(url, {
    method: "GET", headers: { "x-publishable-api-key": key },
  }, send)
}

async function readJson(request: Request) {
  const length = request.headers.get("content-length")
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_SEARCH_BYTES)) return null
  if (!request.body) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let bytes = 0
  let value = ""
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      bytes += next.value.byteLength
      if (bytes > MAX_SEARCH_BYTES) return null
      value += decoder.decode(next.value, { stream: true })
    }
    return JSON.parse(value + decoder.decode()) as unknown
  } catch {
    return null
  } finally {
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

function validFilter(value: unknown): boolean {
  const term = (entry: unknown) => typeof entry === "string" && entry.length <= 512
  if (term(value)) return true
  return Array.isArray(value) && value.length <= 24 && value.every((entry: unknown) =>
    term(entry) || (Array.isArray(entry) && entry.length <= 24 && entry.every(term)))
}

// This route accepts only ordinary POST searches against the one public fixture index.
export async function previewSearch(request: Request, env: Env, send: Transport = fetch) {
  if (!isPreviewBrowseIngress(env) && !isCommerceReviewIngress(env)) return jsonError(404, "Not found")
  if (request.method !== "POST") return jsonError(405, "Method not allowed")
  if (request.headers.get("origin") !== SITE) return jsonError(403, "Preview origin is required")
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return jsonError(415, "Preview search expects JSON")
  }
  const body = await readJson(request)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError(400, "Invalid preview search")
  }
  const search = body as Record<string, unknown>
  const limit = search.limit ?? 20
  const offset = search.offset ?? 0
  if (Object.keys(search).some(name => !SEARCH_PARAMS.has(name)) ||
      (search.q !== undefined && (typeof search.q !== "string" || search.q.length > 100)) ||
      (typeof limit !== "number" || !Number.isInteger(limit) || limit < 0 || limit > 20) ||
      (typeof offset !== "number" || !Number.isInteger(offset) || offset < 0 || offset > 100) ||
      (search.facets !== undefined && (!Array.isArray(search.facets) || search.facets.length > 24 ||
        !search.facets.every((facet: unknown) => typeof facet === "string" && /^[a-z0-9_.]{1,65}$/i.test(facet)))) ||
      (search.filter !== undefined && !validFilter(search.filter))) {
    return jsonError(400, "Invalid preview search")
  }
  const key = env.NEXT_PUBLIC_MEILISEARCH_API_KEY
  if (!key || env.MEILISEARCH_SERVER_HOST !== "http://meilisearch:7700") {
    return jsonError(503, "Preview search is not configured")
  }
  return requestUpstream(new URL("http://meilisearch:7700/indexes/preview_products/search"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ ...search, limit, offset }),
  }, send)
}
