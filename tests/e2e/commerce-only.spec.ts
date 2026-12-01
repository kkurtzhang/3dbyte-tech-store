import { expect, test } from "@playwright/test"

test("commerce routes remain reachable without exposing the shopping assistant", async ({ page, request }) => {
  await page.goto("/bundles")
  await expect(page.getByRole("heading", { name: "Product Bundles" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Browse All Products" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Shopping assistant", exact: true })).toHaveCount(0)

  for (const path of ["/api/ai-shopping-assistant", "/api/ai-shopping-assistant/support-ticket"]) {
    expect((await request.post(path, { data: {} })).status(), path).toBe(404)
  }
})
