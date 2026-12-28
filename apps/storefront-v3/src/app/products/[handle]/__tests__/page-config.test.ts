import { readFileSync } from "node:fs"
import path from "node:path"

import { generateMetadata } from "../page"
import { generateMetadata as bundleMetadata } from "../../../bundles/[handle]/page"
import { getProductReadByHandle } from "@/lib/medusa/products"

jest.mock("@/lib/medusa/products", () => ({
  getProductReadByHandle: jest.fn(),
  getProductHandles: jest.fn(),
}))

jest.mock("@/features/product/templates/product-template", () => ({
  ProductTemplate: () => null,
}))

jest.mock("@/features/product/lib/load-product-page-data", () => ({
  loadProductPageData: jest.fn(),
}))

jest.mock("@/lib/medusa/filament-bulk", () => ({
  getFilamentBulkOffer: jest.fn().mockResolvedValue(null),
  getFilamentMixCatalogue: jest.fn().mockResolvedValue(null),
}))

jest.mock("@/lib/medusa/regions.server", () => ({
  getPricingContext: jest.fn(),
}))

describe("product detail route config", () => {
  it("uses the detail route and falls back to the title for missing copy", async () => {
    ;(getProductReadByHandle as jest.Mock).mockResolvedValue({
      status: "live",
      product: {
        title: "RC Essential",
        description: "  ",
        bundle: { id: "bundle_1" },
      },
    })
    const params = Promise.resolve({ handle: "rc-essential" })
    const product = await generateMetadata({ params })
    const bundle = await bundleMetadata({ params })
    expect(product.alternates?.canonical).toBe("/products/rc-essential")
    expect(bundle.alternates?.canonical).toBe("/bundles/rc-essential")
    expect(product.description).toContain("RC Essential")
    expect(bundle.description).toContain("RC Essential")
  })

  it("stays dynamic because pricing reads region cookies", () => {
    const source = readFileSync(path.resolve(__dirname, "../page.tsx"), "utf8")

    expect(source).toContain('export const dynamic = "force-dynamic"')
  })

  it("does not bake the site name into product metadata titles", async () => {
    ;(getProductReadByHandle as jest.Mock).mockResolvedValue({
      status: "live",
      product: {
        title: "Polymaker PETG Black 1kg",
        description: "Tough PETG filament",
        thumbnail: "https://cdn.example.com/petg.jpg",
      },
    })

    await expect(
      generateMetadata({
        params: Promise.resolve({ handle: "polymaker-petg-black" }),
      })
    ).resolves.toEqual(
      expect.objectContaining({
        title: "Polymaker PETG Black 1kg",
        description: "Tough PETG filament",
      })
    )
  })
})
