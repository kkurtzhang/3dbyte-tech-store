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

test("standalone variant links and sparse option combinations never offer another SKU", async ({ page }) => {
  test.skip(process.env.COMMERCE_CI_FIXTURE !== "1", "Requires the synthetic filament catalogue")
  const productPath = "/products/ci-mixed-filament"
  const cartButton = page.getByRole("button", { name: "Add to Cart", exact: true })
  const selectButton = page.getByRole("button", { name: "Select Options", exact: true })
  const blackSku = page.getByText("SKU BLACK-PLA", { exact: true })
  const whiteSku = page.getByText("SKU WHITE-PETG", { exact: true })

  await page.goto(`${productPath}?variant=ci_white_petg`)
  await expect(page.getByRole("heading", { name: "CI Mixed Filament" })).toBeVisible()
  await expect(whiteSku.filter({ visible: true })).toBeVisible()
  await expect(page.getByText(/\$24\.00/).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "White", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "PETG", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(cartButton).toBeEnabled()

  await page.goto(`${productPath}?variant=ci_retired`)
  await expect(page.getByText("This selection is unavailable. Choose an available option.", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(blackSku).toHaveCount(0)
  await expect(selectButton).toBeDisabled()
  await page.getByRole("button", { name: "White", exact: true }).click()
  await page.getByRole("button", { name: "PLA", exact: true }).click()
  await expect(selectButton).toBeDisabled()
  await expect(whiteSku).toHaveCount(0)
  await expect(page).toHaveURL(/variant=ci_retired/)
  await page.getByRole("button", { name: "PETG", exact: true }).click()
  await expect(page).toHaveURL(/variant=ci_white_petg/)
  await expect(whiteSku.filter({ visible: true })).toBeVisible()
  await expect(cartButton).toBeEnabled()

  await page.goto(productPath)
  await expect(blackSku.filter({ visible: true })).toBeVisible()
  await expect(cartButton).toBeEnabled()
  await page.getByRole("button", { name: "White", exact: true }).click()
  await expect(blackSku).toHaveCount(0)
  await expect(selectButton).toBeDisabled()

  await page.goto(`${productPath}?variant=ci_black_petg`)
  await expect(page.getByText("SKU BLACK-PETG", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText("Out of Stock", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(cartButton).toHaveCount(0)
})

test("selected filament adds the exact SKU and total to the cart", async ({ page, context, request }) => {
  test.skip(process.env.COMMERCE_CI_FIXTURE !== "1", "Requires the synthetic filament catalogue and cart")
  await page.goto("/products/ci-mixed-filament?variant=ci_white_petg")
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click()
  await expect.poll(async () => (await context.cookies()).find(
    ({ name }) => name === "_medusa_cart_id",
  )?.value ?? "").toMatch(/^cart_ci_/)
  const { value: cartId } = (await context.cookies()).find(({ name }) => name === "_medusa_cart_id")!
  const grant = (await context.cookies()).find(({ name }) => name === "_3db_shopping_cart")
  expect(grant?.httpOnly).toBe(true)
  expect(grant?.value.startsWith(cartId + ".")).toBe(true)
  const fixtureOrigin = process.env.MEDUSA_SERVER_BACKEND_URL ?? "http://127.0.0.1:9031"
  await expect.poll(async () => {
    const response = await request.get(`${fixtureOrigin}/store/carts/${cartId}`)
    return response.ok() ? await response.json() : null
  }).toMatchObject({
    cart: {
      currency_code: "aud",
      total: 24,
      items: [{ variant_id: "ci_white_petg", quantity: 1, unit_price: 24, variant: { sku: "WHITE-PETG" } }],
    },
  })
})

test("product and bundle metadata use the same preferred URLs as the sitemap", async ({ request }) => {
  test.skip(process.env.COMMERCE_CI_FIXTURE !== "1", "Requires the synthetic catalogue")
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://store.3dbytetech.com.au").origin
  const indexable = site === "https://store.3dbytetech.com.au"
  const cases = [
    ["/", "/"],
    ["/products/ci-mixed-filament?variant=ci_white_petg", "/products/ci-mixed-filament"],
    ["/products/ci-printer-care-kit", "/products/ci-printer-care-kit"],
    ["/bundles/ci-printer-care-kit", "/products/ci-printer-care-kit"],
    ["/bundles", "/bundles"],
  ]
  for (const [route, canonical] of cases) {
    // A non-JS crawler receives the complete tags in the server-rendered head.
    const response = await request.get(route, { headers: { "user-agent": "Twitterbot/1.0" } })
    expect(response.ok(), route).toBe(true)
    const html = await response.text()
    const head = html.split("</head>", 1)[0]
    const canonicals = Array.from(head.matchAll(/<link rel="canonical" href="([^"]+)"\s*\/?>/g), (match) => match[1])
    expect(canonicals, route).toHaveLength(1)
    expect(new URL(canonicals[0]).href, route).toBe(`${site}${canonical}`)
    if (!indexable) expect(head, route).toContain('name="robots" content="noindex, nofollow"')
  }
  const sitemap = await (await request.get("/sitemap.xml")).text()
  if (indexable) {
    for (const [, canonical] of cases) {
      expect(sitemap).toContain(`<loc>${site}${canonical}</loc>`)
    }
    expect(sitemap).not.toContain("/bundles/ci-printer-care-kit")
  } else {
    expect(sitemap).not.toContain("<loc>")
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
