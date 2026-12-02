import { expect, test } from "@playwright/test"

test("commerce routes remain reachable without exposing the shopping assistant", async ({ page, request }) => {
  const response = await page.goto("/bundles")
  expect(response?.status()).toBe(200)
  await expect(page.getByRole("heading", { name: "Product Bundles" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Browse All Products" })).toBeVisible()
  if (process.env.COMMERCE_CI_FIXTURE === "1") {
    await expect(page.getByRole("heading", { name: "CI Printer Care Kit" })).toBeVisible()
    await expect(page.getByText("Cleaning Brush", { exact: true })).toBeVisible()
    await expect(page.getByRole("link", { name: "Configure Bundle" })).toHaveAttribute(
      "href", "/bundles/ci-printer-care-kit"
    )
  }
  await expect(page.getByRole("button", { name: "Shopping assistant", exact: true })).toHaveCount(0)

  for (const path of ["/api/ai-shopping-assistant", "/api/ai-shopping-assistant/support-ticket"]) {
    expect((await request.post(path, { data: {} })).status(), path).toBe(404)
  }
})

test("filament picker combines colours from different products", async ({ page }) => {
  test.skip(process.env.COMMERCE_CI_FIXTURE !== "1", "Uses the synthetic commerce catalogue")
  await page.goto("/bundles")
  await page.getByRole("link", { name: /mix & match filament/i }).click()
  await expect(page.getByRole("heading", { name: "Mix & Match Filament" })).toBeVisible()
  await expect(page.getByLabel("Discount tiers")).toContainText("5+ rolls")
  await expect(page.getByLabel("Discount tiers")).toContainText("10+ rolls")
  await page.getByRole("spinbutton", { name: "CI PLA Black quantity" }).fill("3")
  await page.getByRole("spinbutton", { name: "CI PETG Blue quantity" }).fill("2")
  await expect(page.getByText("5 rolls selected")).toBeVisible()
  await expect(page.getByText(/Add 5 more eligible rolls to unlock/)).toBeVisible()
  await page.getByRole("spinbutton", { name: "CI PETG Blue quantity" }).fill("6")
  await expect(page.getByText(/Add 1 more eligible roll to unlock/)).toBeVisible()
  await page.getByRole("spinbutton", { name: "CI PETG Blue quantity" }).fill("7")
  await expect(page.getByText(/Highest discount reached/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Add mix to cart" })).toBeEnabled()
})

test("commerce pages declare clean canonicals without indexing preview hosts", async ({ request }) => {
  test.skip(process.env.COMMERCE_CI_FIXTURE !== "1", "Uses the synthetic commerce catalogue")
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001"
  const routes = [
    ["/", "/"],
    ["/products/ci-standalone?from=%2Fbundles&fromLabel=Bundles", "/products/ci-standalone"],
    ["/products/ci-printer-care-kit", "/products/ci-printer-care-kit"],
    ["/bundles/ci-printer-care-kit", "/products/ci-printer-care-kit"],
    ["/filament-mix", "/filament-mix"],
  ] as const
  for (const [path, canonical] of routes) {
    const response = await request.get(path, { headers: { "user-agent": "Googlebot" } })
    expect(response.status(), path).toBe(200)
    const html = await response.text()
    const canonicals = [...html.matchAll(/<link rel="canonical" href="([^"]+)"[^>]*>/g)]
    expect(canonicals, path).toHaveLength(1)
    expect(new URL(canonicals[0][1]).href, path).toBe(new URL(canonical, origin).href)
    expect(html, path).toContain('<meta name="robots" content="noindex, nofollow"/>')
  }
})
