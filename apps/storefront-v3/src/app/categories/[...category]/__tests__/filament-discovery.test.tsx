import { render, screen } from "@testing-library/react"
import CategoryPage from "../page"
import { getCategoryByHandle } from "@/lib/medusa/categories"
import { getFilamentMixCatalogue } from "@/lib/medusa/filament-bulk"
import { searchProducts, type ProductHit } from "@/lib/search/products"
import type { MedusaProductCategory } from "@/lib/medusa/types"
import type { ReactNode } from "react"
import type { ProductGridProps } from "@/features/shop/components/product-grid"

jest.mock("next/navigation", () => ({ notFound: jest.fn() }))
jest.mock("@/lib/medusa/categories", () => ({ getCategoryByHandle: jest.fn() }))
jest.mock("@/lib/medusa/filament-bulk", () => ({ getFilamentMixCatalogue: jest.fn() }))
jest.mock("@/lib/search/products", () => ({ searchProducts: jest.fn() }))
jest.mock("@/lib/medusa/regions.server", () => ({
  getPricingContext: jest.fn().mockResolvedValue({ country_code: "au", currency_code: "aud", region_id: "reg_au" }),
}))
jest.mock("@/features/filament/components/filament-mix-picker", () => ({ FilamentMixPicker: () => <p>Integrated mix picker</p> }))
jest.mock("@/features/shop/components/product-grid", () => ({
  ProductGrid: ({ products, filamentMixProductIds }: ProductGridProps) => (
    <ul aria-label="Catalogue products">{products.map(product => <li key={product.id}>
      {product.title}{filamentMixProductIds?.includes(product.id) ? " — Mix & Match" : ""}
    </li>)}</ul>
  ),
}))
jest.mock("@/features/shop/components/shop-sort", () => ({ ShopSort: () => null }))
jest.mock("@/components/filters/category-filters", () => ({ CategoryFilters: () => null }))
jest.mock("@/components/layout/listing-pagination", () => ({ ListingPagination: () => null }))
jest.mock("@/components/layout/listing-layout", () => ({
  ListingLayout: ({ header, children }: { header: ReactNode; children: ReactNode }) => <main>{header}{children}</main>,
}))
jest.mock("@/features/shop/components/shop-error-state", () => ({ ShopErrorState: () => null }))
jest.mock("@/features/shop/components/shop-empty-state", () => ({ ShopEmptyState: () => null }))

const categories = jest.mocked(getCategoryByHandle)
const catalogue = jest.mocked(getFilamentMixCatalogue)
const search = jest.mocked(searchProducts)

function product(id: string, title: string, inventory: number): ProductHit {
  return {
    id, title, handle: id,
    price: 25, price_aud: 25, currency_code: "aud",
    in_stock: inventory > 0,
    inventory_quantity: inventory,
    on_sale: false,
    category_ids: ["pc_filament"],
    categories: ["Filament"],
    variants: [],
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  categories.mockResolvedValue({ id: "pc_filament", name: "Filament" } as MedusaProductCategory)
  search.mockResolvedValue({
    products: [
      product("prod_in", "Eligible PLA", 3),
      product("prod_out", "Sold out PETG", 0),
      product("prod_other", "Another filament", 4),
    ],
    totalCount: 3,
    facets: {},
  })
  catalogue.mockResolvedValue({
    offer: {
      product_ids: ["prod_in", "prod_out"],
      variant_ids: ["variant_in", "variant_out"],
      tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
    },
    groups: [
      { id: "prod_in", title: "Eligible PLA", options: [{ id: "variant_in", title: "White", regularPrice: 25, max: 3 }] },
      { id: "prod_out", title: "Sold out PETG", options: [{ id: "variant_out", title: "Red", regularPrice: 25, max: 0 }] },
    ],
  })
})

test("shows the offer before the normal product listing and labels eligible in-stock products only", async () => {
  render(await CategoryPage({
    params: Promise.resolve({ category: ["filament"] }),
    searchParams: Promise.resolve({}),
  }))
  expect(screen.getByRole("heading", { name: "Mix & Match Filament" })).toBeVisible()
  expect(screen.getByText("Choose eligible rolls")).toBeVisible()
  expect(screen.getByText("Eligible PLA — Mix & Match")).toBeVisible()
  expect(screen.getByText("Sold out PETG")).toBeVisible()
  expect(screen.getByText("Another filament")).toBeVisible()
  expect(search).toHaveBeenCalledWith(expect.objectContaining({
    filters: expect.objectContaining({ categoryIds: ["pc_filament"] }),
  }))
})

test("leaves unrelated categories and an unavailable offer as an ordinary listing", async () => {
  const listing = await CategoryPage({
    params: Promise.resolve({ category: ["parts"] }),
    searchParams: Promise.resolve({}),
  })
  const { unmount } = render(listing)
  expect(catalogue).not.toHaveBeenCalled()
  expect(screen.queryByRole("heading", { name: "Mix & Match Filament" })).not.toBeInTheDocument()
  unmount()
  catalogue.mockResolvedValue(null)
  render(await CategoryPage({
    params: Promise.resolve({ category: ["filament"] }),
    searchParams: Promise.resolve({}),
  }))
  expect(screen.getByText("Eligible PLA")).toBeVisible()
  expect(screen.queryByRole("heading", { name: "Mix & Match Filament" })).not.toBeInTheDocument()
})
