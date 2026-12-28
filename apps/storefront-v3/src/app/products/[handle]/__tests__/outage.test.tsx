import { render, screen } from "@testing-library/react"
import ProductPage, { generateMetadata } from "../page"
import BundlePage, { generateMetadata as bundleMetadata } from "../../../bundles/[handle]/page"
import { getFilamentBulkOffer } from "@/lib/medusa/filament-bulk"
import { getPricingContext } from "@/lib/medusa/regions.server"
import { getProductReadByHandle } from "@/lib/medusa/products"
import { loadProductPageData } from "@/features/product/lib/load-product-page-data"

jest.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND") },
  unstable_rethrow: jest.fn(),
}))
jest.mock("@/lib/medusa/products", () => ({
  getProductReadByHandle: jest.fn(),
}))
jest.mock("@/lib/medusa/regions.server", () => ({ getPricingContext: jest.fn() }))
jest.mock("@/lib/medusa/filament-bulk", () => ({
  getFilamentBulkOffer: jest.fn(),
}))
jest.mock("@/features/product/lib/load-product-page-data", () => ({
  loadProductPageData: jest.fn(),
}))
jest.mock("@/features/product/templates/product-template", () => ({
  ProductTemplate: () => <button>Purchase</button>,
}))

const props = { params: Promise.resolve({ handle: "rc-essential" }), searchParams: Promise.resolve({}) }
const pricing = getPricingContext as jest.Mock
const page = loadProductPageData as jest.Mock
const summary = getProductReadByHandle as jest.Mock

beforeEach(() => {
  jest.resetAllMocks()
  ;(getFilamentBulkOffer as jest.Mock).mockResolvedValue(null)
  pricing.mockResolvedValue({ currency_code: "aud", country_code: "au" })
  summary.mockResolvedValue({ status: "unavailable" })
})

describe.each([
  { kind: "product", route: ProductPage, metadata: generateMetadata },
  { kind: "bundle", route: BundlePage, metadata: bundleMetadata },
])("$kind during a Medusa restart", ({ route, metadata }) => {
  it("offers recovery without a purchase action when regions return 503", async () => {
    pricing.mockRejectedValueOnce(Object.assign(new Error("Unavailable"), { status: 503 }))
    summary.mockResolvedValue({ status: "cached_read_only", product: { title: "RC Essential" } })
    render(await route(props))
    expect(screen.getByText("RC Essential")).toBeVisible()
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible()
    expect(screen.queryByText("Purchase")).not.toBeInTheDocument()
    expect(page).not.toHaveBeenCalled()
  })

  it("keeps a failed catalogue read distinct from a missing product", async () => {
    page.mockResolvedValueOnce({ status: "unavailable" })
    render(await route(props))
    expect(screen.getByText(/temporarily unavailable/i)).toBeVisible()
    expect((await metadata(props)).title).not.toMatch(/not found/i)
  })

  it("preserves an authoritative 404", async () => {
    page.mockResolvedValueOnce(null)
    await expect(route(props)).rejects.toThrow("NOT_FOUND")
  })

  it("uses live data again when Medusa recovers", async () => {
    page.mockResolvedValue({ status: "live", product: { id: "p" }, bundleLink: { id: "b" }, bundleProduct: { id: "b" } })
    render(await route(props))
    expect(screen.getByText("Purchase")).toBeVisible()
  })
})

it("does not report an outage as a missing bundle when only cached details exist", async () => {
  page.mockResolvedValue({ status: "cached_read_only", product: { title: "RC Essential" } })
  render(await BundlePage(props))
  expect(screen.getByText("RC Essential")).toBeVisible()
  expect(screen.queryByText("Purchase")).not.toBeInTheDocument()
})

it("still rejects a live non-bundle on the bundle route", async () => {
  page.mockResolvedValue({ status: "live", product: { title: "Other" }, bundleLink: null })
  await expect(BundlePage(props)).rejects.toThrow("NOT_FOUND")
})

it("keeps a slow optional offer from holding the product page open", async () => {
  jest.useFakeTimers()
  try {
    ;(getFilamentBulkOffer as jest.Mock).mockReturnValueOnce(new Promise(() => {}))
    page.mockResolvedValueOnce({ status: "live", product: { id: "p" } })
    const view = ProductPage(props)
    await jest.advanceTimersByTimeAsync(3000)
    expect(await Promise.race([view, Promise.resolve("pending")])).not.toBe("pending")
    render(await view)
    expect(screen.getByText("Purchase")).toBeVisible()
  } finally {
    jest.useRealTimers()
  }
})

it("shows recovery when the detail request stalls", async () => {
  jest.useFakeTimers()
  try {
    page.mockReturnValueOnce(new Promise(() => {}))
    const view = ProductPage(props)
    await jest.advanceTimersByTimeAsync(8000)
    render(await view)
    expect(screen.getByText(/temporarily unavailable/i)).toBeVisible()
  } finally {
    jest.useRealTimers()
  }
})
