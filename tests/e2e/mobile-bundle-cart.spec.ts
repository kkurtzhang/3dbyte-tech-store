import { expect, test } from "@playwright/test"

const handle = process.env.E2E_BUNDLE_HANDLE || "test-bundle-product"

test.describe("Mobile bundle purchase controls", () => {
  test.use({ hasTouch: true })

  test("small phones and tablets can reach the header cart", async ({
    page,
  }) => {
    await page.goto(`/products/${handle}`)
    const cart = page.getByRole("button", { name: /open cart/i })
    await expect(cart).toBeVisible()
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    for (const width of [320, 768, 820, 1024]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(
        page
          .getByRole("button", { name: /open menu/i })
          .or(
            page
              .locator("header nav")
              .getByRole("link", { name: "Shop", exact: true })
          )
      ).toBeVisible()
      const header = await page
        .locator("header")
        .evaluate((el) => ({ page: el.scrollWidth, viewport: el.clientWidth }))
      expect(header.page, `Header at ${width}px`).toBeLessThanOrEqual(
        header.viewport
      )
      await cart.tap({ trial: true })
    }
    await page.setViewportSize({ width: 768, height: 844 })
    await cart.tap()
    await expect(page.getByRole("dialog")).toContainText(/cart/i)
  })

  test("scrolled mobile header hides the text beneath its icons", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/bundles/${handle}`)
    const add = page.getByRole("button", { name: /add bundle to cart/i })
    await add.scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollTo(0, 200))
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0)
    const header = page.locator("header")
    await expect(header).toBeInViewport()
    // Use the browser's colour parser so this works for both light and dark themes.
    const alpha = await header.evaluate((element) => {
      const context = document.createElement("canvas").getContext("2d")!
      context.fillStyle = getComputedStyle(element).backgroundColor
      context.fillRect(0, 0, 1, 1)
      return context.getImageData(0, 0, 1, 1).data[3]
    })
    expect(alpha).toBe(255)
  })

  for (const [route, width] of [
    ["bundles", 390],
    ["products", 430],
  ] as const) {
    test(`${route} at ${width}px keeps the cart action reachable`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`/${route}/${handle}`)
      if (handle === "test-bundle-product") {
        await page.getByRole("button", { name: "Black - 180" }).tap()
      }

      const add = page.getByRole("button", { name: /add bundle to cart/i })
      await expect(add).toBeEnabled()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const title = await page.locator("main h1").first().innerText()

      // A button can be visible and still extend underneath the wishlist.
      const layout = await add.evaluate((button) => {
        const rect = button.getBoundingClientRect()
        const root = document.documentElement
        return {
          left: rect.left,
          right: rect.right,
          viewport: root.clientWidth,
          page: root.scrollWidth,
        }
      })
      expect(layout.left).toBeGreaterThanOrEqual(0)
      expect(layout.right).toBeLessThanOrEqual(layout.viewport)
      expect(layout.page).toBe(layout.viewport)

      const wishlist = page
        .getByRole("button", { name: /save to wishlist/i })
        .first()
      await expect(wishlist).toBeVisible()
      const [cartBox, wishBox] = await Promise.all([
        add.boundingBox(),
        wishlist.boundingBox(),
      ])
      if (!cartBox || !wishBox) throw new Error("Purchase controls are missing")
      expect(
        cartBox.y >= wishBox.y + wishBox.height ||
          cartBox.x + cartBox.width <= wishBox.x
      ).toBe(true)
      await wishlist.tap({ trial: true })
      await add.tap()
      await expect(
        page.getByRole("button", { name: /open cart,\s*1 item/i })
      ).toBeVisible()
      await page.goto("/cart")
      await expect(page.locator("main")).toContainText(title)
      await expect(page.getByText("Proceed to Checkout")).toBeVisible()
    })
  }
  if (handle === "ci-cart-bundle") {
    test("Medusa restart preserves the guest cart and detail page", async ({ page, request }) => {
      const fixture = "http://127.0.0.1:9418/fixture/"
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(`/bundles/${handle}`)
      const title = await page.locator("main h1").first().innerText()
      const add = page.getByRole("button", { name: /add bundle to cart/i })
      await expect(add).toBeEnabled()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await add.tap()
      await expect(page.getByRole("button", { name: /open cart, 1 item/i })).toBeVisible()
      const cartId = () => page.evaluate(() => localStorage.getItem("_medusa_cart_id"))
      const original = await cartId()
      expect(original).toBeTruthy()
      try {
        expect((await request.post(fixture + "offline")).ok()).toBe(true)
        for (const path of ["bundles", "products"]) {
          const response = await page.goto(`/${path}/${handle}`)
          expect(response?.status()).toBe(200)
          await expect(page.getByText(/temporarily unavailable/i).first()).toBeVisible()
          await expect(add).toHaveCount(0)
        }
        await page.goto("/cart")
        await expect(page.getByText("We couldn’t load your cart")).toBeVisible()
        await expect(page.getByText("Your cart is empty")).toHaveCount(0)
        await expect(page.getByText("Proceed to Checkout")).toHaveCount(0)
        expect(await cartId()).toBe(original)
      } finally {
        expect((await request.post(fixture + "online")).ok()).toBe(true)
      }
      await page.getByRole("button", { name: "Try again" }).tap()
      await expect(page.locator("main")).toContainText(title)
      await expect(page.getByText("Proceed to Checkout")).toBeVisible()
      expect(await cartId()).toBe(original)
      await page.goto(`/bundles/${handle}`)
      await expect(add).toBeEnabled()
    })
  }
})
