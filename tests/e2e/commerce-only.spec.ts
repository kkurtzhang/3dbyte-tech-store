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
