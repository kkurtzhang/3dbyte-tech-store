import { devices, expect, test, type Page } from "@playwright/test"

const stage = "https://store.staging.3dbytetech.com.au"
const origin = process.env.E2E_FILAMENT_ORIGIN
const names = ["A", "B"] as const
const fixtures = names.map(name => ({
  path: process.env[`E2E_FILAMENT_PRODUCT_${name}_PATH`],
  options: (process.env[`E2E_FILAMENT_PRODUCT_${name}_OPTIONS`] ?? "").split("|").filter(Boolean),
}))
const { defaultBrowserType: _browser, ...mobile } = devices["iPhone 13"]

function target(path: string) {
  if (!origin || ![stage, "http://127.0.0.1:3001", "http://localhost:3001"].includes(origin)) {
    throw new Error("Filament smoke is limited to staging or a local fixture")
  }
  if (!/^\/(?:products\/[a-z0-9-]+|cart|checkout)$/.test(path)) {
    throw new Error("Use a normal product, cart, or checkout path")
  }
  return origin + path
}

async function addFromProduct(page: Page, fixture: typeof fixtures[number], quantity: number) {
  await page.goto(target(fixture.path!))
  for (const name of fixture.options) {
    await page.getByRole("button", { name, exact: true, pressed: false }).or(
      page.getByRole("button", { name, exact: true, pressed: true }),
    ).first().click()
  }
  for (let i = 1; i < quantity; i++) {
    await page.getByRole("button", { name: "Increase quantity", exact: true }).click()
  }
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click()
  await expect(page.getByText("Added to cart", { exact: true })).toBeVisible()
}

test.describe("filament shopping on a phone", () => {
  test.use(mobile)
  test.skip(!origin || fixtures.some(fixture => !fixture.path),
    "Requires explicit isolated storefront and two in-stock eligible fixture products")
  test.setTimeout(120_000)

  test("normal adds unlock each tier; cart and collapsed checkout show the savings", async ({ page }) => {
    await addFromProduct(page, fixtures[0], 4)
    await page.goto(target("/cart"))
    const offer = page.getByRole("complementary", { name: "Filament bulk pricing" })
    const rolls = (count: number) => offer.getByText(`${count} eligible rolls`, { exact: true })
    const five = page.getByText("5-roll bulk discount", { exact: true })
    const ten = page.getByText("10-roll bulk discount", { exact: true })
    await expect(offer).toContainText(/add 1 more eligible roll/i)
    await expect(five).toHaveCount(0)

    await addFromProduct(page, fixtures[1], 1)
    await page.goto(target("/cart"))
    await expect(five).toBeVisible()
    await expect(offer).toContainText(/add 5 more eligible rolls/i)
    for (let count = 6; count <= 10; count++) {
      await page.getByRole("button", { name: /^increase quantity of/i }).first().click()
      await expect(rolls(count)).toBeVisible()
    }
    await expect(ten).toBeVisible()
    await expect(five).toHaveCount(0)

    await page.getByRole("button", { name: /^decrease quantity of/i }).first().click()
    await expect(rolls(9)).toBeVisible()
    await expect(five).toBeVisible()
    await expect(ten).toHaveCount(0)
    await page.getByRole("button", { name: /^increase quantity of/i }).first().click()
    await expect(ten).toBeVisible()

    await page.goto(target("/checkout"))
    const disclosure = page.locator("summary").filter({ hasText: "Review order summary", visible: true })
    await expect(disclosure).toBeVisible()
    await expect(page.getByText(/you saved/i).first()).toBeVisible()
    await disclosure.click()
    await expect(ten.filter({ visible: true })).toBeVisible()
    await expect(five).toHaveCount(0)
    // No payment, fulfilment, or email side effects in this smoke.
  })
})
