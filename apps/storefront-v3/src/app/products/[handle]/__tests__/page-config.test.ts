import { readFileSync } from "node:fs"
import path from "node:path"

import ProductPage, { generateMetadata } from "../page"
import { render, screen } from "@testing-library/react"
import { loadProductPageData } from "@/features/product/lib/load-product-page-data"
import { getPricingContext } from "@/lib/medusa/regions.server"

jest.mock("@/lib/medusa/products", () => ({
  getProductHandles: jest.fn(),
}))

jest.mock("@/features/product/templates/product-template", () => ({
  ProductTemplate: () => "Normal purchase choices",
}))

jest.mock("@/features/product/lib/load-product-page-data", () => ({
  loadProductPageData: jest.fn(),
}))

jest.mock("@/lib/medusa/regions.server", () => ({
  getPricingContext: jest.fn(),
}))

describe("product detail route config", () => {
  it("stays dynamic because pricing reads region cookies", () => {
    const source = readFileSync(path.resolve(__dirname, "../page.tsx"), "utf8")

    expect(source).toContain('export const dynamic = "force-dynamic"')
  })

  it("does not bake the site name into product metadata titles", async () => {
    ;(loadProductPageData as jest.Mock).mockResolvedValue({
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
        alternates: { canonical: "/products/polymaker-petg-black" },
        openGraph: expect.objectContaining({ url: "/products/polymaker-petg-black" }),
      })
    )
  })
})


describe("protected browse-only fixture presentation", () => {
  const originalAppEnv = process.env.APP_ENV
  const originalBrowse = process.env.COMMERCE_PREVIEW_BROWSE_INGRESS
  const props = {
    params: Promise.resolve({ handle: "commerce-preview-smoke" }),
    searchParams: Promise.resolve({}),
  }

  beforeEach(() => {
    jest.resetAllMocks()
    ;(loadProductPageData as jest.Mock).mockResolvedValue({
      status: "live",
      product: {
        title: "Commerce Preview Smoke",
        variants: [{ calculated_price: { calculated_amount: 23, original_amount: 23, currency_code: "aud" } }],
      },
    })
  })

  afterEach(() => {
    if (originalAppEnv === undefined) delete process.env.APP_ENV
    else process.env.APP_ENV = originalAppEnv
    if (originalBrowse === undefined) delete process.env.COMMERCE_PREVIEW_BROWSE_INGRESS
    else process.env.COMMERCE_PREVIEW_BROWSE_INGRESS = originalBrowse
  })

  it("uses the same Australian catalogue as the preview heading for metadata", async () => {
    process.env.APP_ENV = "commerce-preview"
    process.env.COMMERCE_PREVIEW_BROWSE_INGRESS = "true"
    const pricing = { region_id: "reg_fixture", country_code: "au", currency_code: "aud" }
    ;(getPricingContext as jest.Mock).mockResolvedValue(pricing)

    const metadata = await generateMetadata(props)
    expect(loadProductPageData).toHaveBeenCalledWith("commerce-preview-smoke", pricing)
    render(await ProductPage(props))
    expect(metadata.title).toBe(screen.getByRole("heading").textContent)
    expect(metadata.openGraph?.title).toBe("Commerce Preview Smoke")
    expect(metadata.alternates?.canonical).toBe("/products/commerce-preview-smoke")
  })

  it("distinguishes a missing product from a temporary outage", async () => {
    ;(loadProductPageData as jest.Mock).mockResolvedValueOnce(null)
    expect((await generateMetadata(props)).title).toBe("Product Not Found")
    ;(loadProductPageData as jest.Mock).mockResolvedValueOnce({ status: "unavailable" })
    expect((await generateMetadata(props)).title).toBe("Product catalogue temporarily unavailable")
  })

  it("renders the fixture price and the non-purchase notice instead of purchase controls", async () => {
    process.env.APP_ENV = "commerce-preview"
    process.env.COMMERCE_PREVIEW_BROWSE_INGRESS = "true"
    render(await ProductPage(props))
    expect(screen.getByRole("heading", { name: "Commerce Preview Smoke" })).toBeInTheDocument()
    expect(screen.getByText(/23\.00/)).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("not available for purchase")
    expect(screen.queryByText("Normal purchase choices")).not.toBeInTheDocument()
  })

  it.each(["staging", "production"])("leaves the %s presentation unchanged", async (env) => {
    process.env.APP_ENV = env
    process.env.COMMERCE_PREVIEW_BROWSE_INGRESS = "true"
    render(await ProductPage(props))
    expect(screen.getByText("Normal purchase choices")).toBeInTheDocument()
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })
})
