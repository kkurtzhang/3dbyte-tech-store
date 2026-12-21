import { defineConfig } from "@playwright/test"

// Both Next server actions and the browser SDK must use the same disposable API.
const api = "http://127.0.0.1:9418"
const baseURL = "http://127.0.0.1:3017"
process.env.E2E_BUNDLE_HANDLE = "ci-cart-bundle"

export default defineConfig({
  testDir: "./e2e",
  testMatch: "mobile-bundle-cart.spec.ts",
  forbidOnly: true,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: { baseURL, isMobile: true, hasTouch: true, locale: "en-AU" },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: [
    { command: "node fixtures/cart-api.mjs", url: api + "/health" },
    {
      command:
        "pnpm --dir ../apps/storefront-v3 run predev && pnpm --dir ../apps/storefront-v3 exec next dev --turbopack -H 127.0.0.1 -p 3017",
      // Compile the initial route before the browser starts resizing the viewport.
      url: baseURL + "/products/ci-cart-bundle",
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_SITE_URL: baseURL,
        MEDUSA_SERVER_BACKEND_URL: api,
        NEXT_PUBLIC_MEDUSA_BACKEND_URL: api,
        NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "ci-publishable-placeholder",
        NEXT_PUBLIC_STRAPI_URL: api,
        NEXT_PUBLIC_MEILISEARCH_HOST: api,
        NEXT_PUBLIC_MEILISEARCH_API_KEY: "ci-search-placeholder",
        NEXT_PUBLIC_MEILISEARCH_INDEX_NAME: "ci_products",
      },
    },
  ],
})
