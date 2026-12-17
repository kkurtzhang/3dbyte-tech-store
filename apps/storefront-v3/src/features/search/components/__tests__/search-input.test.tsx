import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"

import { SearchInput } from "../search-input"

const mockSetQuery = jest.fn()
const mockProductList = jest.fn()
const mockPricingContext = jest.fn()
jest.mock("lucide-react", () => ({ Search: () => null, X: () => null, ArrowRight: () => null }))
jest.mock("nuqs", () => ({ useQueryState: () => ["", mockSetQuery] }))
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock("@/lib/medusa/regions", () => ({ getClientPricingContext: () => mockPricingContext() }))
jest.mock("@/lib/medusa/client", () => ({
  sdk: { store: { product: { list: (...args: unknown[]) => mockProductList(...args) } } },
}))

const fixture = { id: "prod_demo", handle: "commerce-preview-smoke", title: "Preview Filament" }

describe("SearchInput", () => {
  const originalFetch = global.fetch
  let mockFetch: jest.Mock

  beforeEach(() => {
    jest.clearAllMocks()
    mockPricingContext.mockReturnValue({})
    mockFetch = jest.fn()
    global.fetch = mockFetch
  })

  afterEach(() => {
    global.fetch = originalFetch
    jest.restoreAllMocks()
  })

  it("uses only the same-origin preview product read and renders the published fixture", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ products: [fixture, { ...fixture, id: "prod_other", handle: "other", title: "Other" }] }),
    })
    render(<SearchInput browseOnly />)
    fireEvent.change(screen.getByRole("textbox", { name: "Search products" }), {
      target: { value: "Preview  Filament" },
    })

    expect(await screen.findByRole("option", { name: "Preview Filament" })).toBeVisible()
    expect(screen.queryByRole("option", { name: "Other" })).not.toBeInTheDocument()
    expect(mockFetch).toHaveBeenCalledWith("/store/products?q=Preview+Filament", expect.objectContaining({
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
    }))
    expect(mockProductList).not.toHaveBeenCalled()
  })

  it("forwards only a valid AU pricing region when requesting priced suggestions", async () => {
    mockPricingContext.mockReturnValue({ region_id: "reg_preview123", country_code: "au", currency_code: "aud" })
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ products: [fixture] }) })
    render(<SearchInput browseOnly />)
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Preview" } })
    await screen.findByRole("option", { name: "Preview Filament" })
    expect(mockFetch).toHaveBeenCalledWith(
      "/store/products?q=Preview&region_id=reg_preview123&country_code=au", expect.anything(),
    )
  })

  it("ends the preview loading state on failure without another backend request", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined)
    mockFetch.mockResolvedValue({ ok: false, status: 502 })
    render(<SearchInput browseOnly />)
    fireEvent.change(screen.getByRole("textbox", { name: "Search products" }), { target: { value: "Preview" } })

    expect(await screen.findByRole("status")).toHaveTextContent("Suggestions are temporarily unavailable.")
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockProductList).not.toHaveBeenCalled()
  })

  it("does not let an older request overwrite the latest query, and clearing removes suggestions", async () => {
    let resolveOld!: (response: unknown) => void
    let resolveLate!: (response: unknown) => void
    mockFetch
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ products: [fixture] }) })
      .mockReturnValueOnce(new Promise((resolve) => { resolveLate = resolve }))
    render(<SearchInput browseOnly />)
    const input = screen.getByRole("textbox", { name: "Search products" })

    fireEvent.change(input, { target: { value: "old" } })
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1))
    fireEvent.change(input, { target: { value: "new" } })
    expect(await screen.findByRole("option", { name: "Preview Filament" })).toBeVisible()
    await act(async () => resolveOld({ ok: true, json: async () => ({ products: [{ ...fixture, title: "Stale" }] }) }))
    expect(screen.queryByRole("option", { name: "Stale" })).not.toBeInTheDocument()
    expect(screen.getByRole("option", { name: "Preview Filament" })).toBeVisible()

    fireEvent.change(input, { target: { value: "late" } })
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(3))
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }))
    await act(async () => resolveLate({ ok: true, json: async () => ({ products: [fixture] }) }))
    expect(input).toHaveValue("")
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument()
  })

  it("restores focus after clearing visible suggestions without reopening the listbox", async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ products: [fixture] }) })
    render(<SearchInput browseOnly />)
    const input = screen.getByRole("textbox", { name: "Search products" })
    fireEvent.change(input, { target: { value: "Preview" } })
    await screen.findByRole("option", { name: "Preview Filament" })

    const clear = screen.getByRole("button", { name: "Clear search" })
    act(() => clear.focus())
    fireEvent.click(clear)

    expect(input).toHaveFocus()
    expect(input).toHaveValue("")
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument()
  })

  it("retains the normal SDK path outside the browse preview", async () => {
    mockProductList.mockResolvedValue({ products: [fixture] })
    render(<SearchInput />)
    fireEvent.change(screen.getByRole("textbox", { name: "Search products" }), { target: { value: "Preview" } })
    await waitFor(() => expect(mockProductList).toHaveBeenCalledWith(expect.objectContaining({ q: "Preview", limit: 6 })))
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
