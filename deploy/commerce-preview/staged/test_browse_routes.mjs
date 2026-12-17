import assert from "node:assert/strict"
import test from "node:test"
import { previewBrowseRequestAllowed, previewProducts, previewSearch } from "../../../apps/storefront-v3/src/lib/commerce-preview/browse-ingress.ts"

const site = "https://commerce-preview.3dbytetech.com.au"
const config = {
  APP_ENV: "commerce-preview",
  COMMERCE_PREVIEW_BROWSE_INGRESS: "true",
  MEDUSA_SERVER_BACKEND_URL: "http://medusa:9000",
  MEILISEARCH_SERVER_HOST: "http://meilisearch:7700",
  NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_preview_fixture",
  NEXT_PUBLIC_MEILISEARCH_API_KEY: "preview_search_fixture",
}
const sensitive = { cookie: "access=session", authorization: "Bearer inbound-not-forwarded",
  "Cf-Access-Jwt-Assertion": "synthetic-not-forwarded" }
const product = (query, method = "GET") => new Request(site + "/store/products?" + query,
  { method, headers: sensitive })
const search = (data, headers = {}, method = "POST") => new Request(site + "/indexes/preview_products/search",
  { method, body: method === "GET" ? undefined : JSON.stringify(data),
    headers: { ...sensitive, origin: site, "content-type": "application/json", ...headers } })
const never = () => { throw new Error("No upstream expected") }

test("ordinary product autocomplete has a fixed query projection and private origin", async () => {
  const response = await previewProducts(product("q=fixture&region_id=reg_previewfixture&country_code=au&currency_code=aud&limit=6&fields=id"), config,
    async (url, init) => {
      assert.equal(url.origin, "http://medusa:9000")
      assert.equal(url.pathname, "/store/products")
      assert.equal(url.searchParams.get("q"), "fixture")
      assert.equal(url.searchParams.get("region_id"), "reg_previewfixture")
      assert.equal(url.searchParams.get("country_code"), "au")
      if (url.searchParams.has("currency_code")) {
        return Response.json({
          message: "Invalid request: Unrecognized fields: 'currency_code'",
        }, { status: 400 })
      }
      assert.match(url.searchParams.get("fields"), /calculated_price/)
      assert.equal(url.searchParams.get("limit"), "6")
      assert.deepEqual(init.headers, { "x-publishable-api-key": "pk_preview_fixture" })
      assert.equal(init.redirect, "error")
      assert.equal(init.cache, "no-store")
      return Response.json({ products: [{
        handle: "commerce-preview-smoke",
        variants: [{ calculated_price: { calculated_amount: 23, currency_code: "aud" } }],
      }] }, {
        headers: { "Set-Cookie": "discard=fixture", Location: "/discard" }
      })
    })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  assert.equal(response.headers.get("set-cookie"), null)
  assert.equal(response.headers.get("location"), null)
  const result = (await response.json()).products[0]
  assert.equal(result.handle, "commerce-preview-smoke")
  assert.deepEqual(result.variants[0].calculated_price, { calculated_amount: 23, currency_code: "aud" })
})

test("a fresh browser without a region receives catalogue suggestions without price fields", async () => {
  for (const query of [
    "q=Preview",
    "q=Preview&country_code=au&currency_code=aud&fields=*variants.calculated_price",
  ]) {
    const response = await previewProducts(product(query), config, async (url, init) => {
      assert.equal(url.origin, "http://medusa:9000")
      assert.equal(url.searchParams.get("q"), "Preview")
      assert.equal(url.searchParams.get("limit"), "6")
      assert.deepEqual(init.headers, { "x-publishable-api-key": "pk_preview_fixture" })
      if (!url.searchParams.has("region_id") && url.searchParams.get("fields").includes("calculated_price")) {
        return Response.json({ message: "Missing required pricing context to calculate prices - region_id" }, { status: 400 })
      }
      assert.doesNotMatch(url.searchParams.get("fields"), /calculated_price|variants\.prices/)
      assert.equal(url.searchParams.has("region_id"), false)
      assert.equal(url.searchParams.has("country_code"), false)
      assert.equal(url.searchParams.has("currency_code"), false)
      return Response.json({ products: [{ handle: "commerce-preview-smoke" }] })
    })
    assert.equal(response.status, 200)
    assert.equal((await response.json()).products[0].handle, "commerce-preview-smoke")
  }
})

test("ordinary browser facet POST uses the fixture product index and search-only credential", async () => {
  const op = { q: "fixture", limit: 0, facets: ["brand.id", "price_aud"], filter: ["is_bundle = false"] }
  const response = await previewSearch(search(op), config, async (url, init) => {
    assert.equal(url.href, "http://meilisearch:7700/indexes/preview_products/search")
    assert.deepEqual(init.headers, { "Content-Type": "application/json", Authorization: "Bearer preview_search_fixture" })
    assert.deepEqual(JSON.parse(init.body), { ...op, offset: 0 })
    assert.equal(init.redirect, "error")
    return Response.json({ facetDistribution: { price_aud: { 23: 1 } } })
  })
  assert.equal((await response.json()).facetDistribution.price_aud[23], 1)
})

test("staging, production, and unchanged phase two cannot use either preview endpoint", async () => {
  for (const env of [{...config, APP_ENV:"staging"}, {...config, APP_ENV:"production"},
                     {...config, COMMERCE_PREVIEW_BROWSE_INGRESS:undefined}]) {
    assert.equal((await previewProducts(product("q=fixture"), env, never)).status, 404)
    assert.equal((await previewSearch(search({q:"fixture"}), env, never)).status, 404)
  }
})

test("methods, extra product parameters, and multiple parameter values are rejected", async () => {
  assert.equal((await previewProducts(product("q=fixture", "POST"), config, never)).status, 405)
  assert.equal((await previewSearch(search({}, {}, "GET"), config, never)).status, 405)
  for (const bad of ["q=one&q=two", "q=fixture&sales_channel_id=other", "currency_code=usd&q=fixture", "country_code=us&q=fixture", "q="]) {
    assert.equal((await previewProducts(product(bad), config, never)).status, 400)
  }
})

test("wrong origin, invalid content type, oversized body and non-search operations are rejected", async () => {
  assert.equal((await previewSearch(search({}, { origin:"https://elsewhere.invalid" }), config, never)).status, 403)
  assert.equal((await previewSearch(search({}, { "content-type":"text/plain" }), config, never)).status, 415)
  for (const op of [{ indexUid:"other" }, { queries:[] }, { q:"x".repeat(8192) }, { limit:500 }, { filter:{} }]) {
    assert.equal((await previewSearch(search(op), config, never)).status, 400)
  }
})

test("incorrect private origins fail closed and upstream failure does not disclose response", async () => {
  assert.equal((await previewProducts(product("q=fixture"),
    {...config, MEDUSA_SERVER_BACKEND_URL:"https://unconfigured.invalid"}, never)).status, 503)
  assert.equal((await previewSearch(search({}), {...config, MEILISEARCH_SERVER_HOST:"https://unconfigured.invalid"}, never)).status, 503)
  const response = await previewSearch(search({}), config, async () =>
    new Response("synthetic backend disclosure", { status: 401 }))
  assert.equal(response.status, 502)
  assert.doesNotMatch(await response.text(), /disclosure/)
})

test("browse gate only allows the fixture read, local shell assets and the one read-only index search", () => {
  for (const path of ["/", "/shop", "/search", "/products/commerce-preview-smoke",
    "/_next/static/chunks/main.js", "/brand/logos/logo-icon.svg", "/favicons/favicon.ico"]) {
    assert.equal(previewBrowseRequestAllowed(path, "GET"), true, path)
    assert.equal(previewBrowseRequestAllowed(path, "POST"), false, path)
  }
  for (const path of ["/products/not-the-fixture", "/app", "/admin", "/api/health",
    "/api/ai-shopping-assistant", "/api/revalidate", "/checkout", "/store/carts",
    "/indexes", "/indexes/preview_products/settings", "/indexes/preview_products/documents",
    "/indexes/addresses/search", "/multi-search",
    "/_next/static/../unlisted", "/_next/image"]) {
    for (const method of ["GET", "POST"]) assert.equal(previewBrowseRequestAllowed(path, method), false, path)
  }
  assert.equal(previewBrowseRequestAllowed("/_next/image", "GET", "/brand/logos/logo-primary-horizontal-640w.png"), true)
  assert.equal(previewBrowseRequestAllowed("/_next/image", "GET", "https://outside.invalid/file.png"), false)
  assert.equal(previewBrowseRequestAllowed("/store/products", "GET"), true)
  assert.equal(previewBrowseRequestAllowed("/store/products", "POST"), false)
  assert.equal(previewBrowseRequestAllowed("/indexes/preview_products/search", "POST"), true)
  assert.equal(previewBrowseRequestAllowed("/indexes/preview_products/search", "GET"), false)
})
