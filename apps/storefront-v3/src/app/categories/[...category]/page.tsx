import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { getCategoryByHandle } from "@/lib/medusa/categories"
import { searchProducts } from "@/lib/search/products"
import { ProductGrid } from "@/features/shop/components/product-grid"
import { ShopSort, type SortOption } from "@/features/shop/components/shop-sort"
import { ShopErrorState } from "@/features/shop/components/shop-error-state"
import { ShopEmptyState } from "@/features/shop/components/shop-empty-state"
import { ListingLayout } from "@/components/layout/listing-layout"
import { ListingPagination } from "@/components/layout/listing-pagination"
import { CategoryFilters } from "@/components/filters/category-filters"
import { parseDynamicOptionParams } from "@/lib/utils/search-params"
import { getPricingContext } from "@/lib/medusa/regions.server"
import { getFilamentMixCatalogue } from "@/lib/medusa/filament-bulk"
import { FilamentOfferPanel } from "@/features/filament/components/filament-offer-panel"

// Force dynamic rendering to prevent caching
export const dynamic = "force-dynamic"

interface CategoryPageProps {
  params: Promise<{ category: string[] }>
  searchParams: Promise<{
    page?: string
    sort?: SortOption
    brand?: string
    collection?: string
    onSale?: string
    inStock?: string
    minPrice?: string
    maxPrice?: string
    // Dynamic options (e.g., options_colour, options_size)
    [key: `options_${string}`]: string | undefined
  }>
}

/**
 * Build category URL with query params preserving filters
 */
function buildCategoryUrl(
  categoryHandle: string[],
  pageNum: number,
  sort: string,
  filters: {
    brand?: string
    collection?: string
    onSale?: string
    inStock?: string
    minPrice?: string
    maxPrice?: string
    options?: Record<string, string[]>
  }
): string {
  const params = new URLSearchParams()

  if (pageNum > 1) params.set("page", pageNum.toString())
  if (sort !== "newest") params.set("sort", sort)
  if (filters.brand) params.set("brand", filters.brand)
  if (filters.collection) params.set("collection", filters.collection)
  if (filters.onSale) params.set("onSale", filters.onSale)
  if (filters.inStock) params.set("inStock", filters.inStock)
  if (filters.minPrice) params.set("minPrice", filters.minPrice)
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice)

  // Add dynamic options
  if (filters.options) {
    Object.entries(filters.options).forEach(([key, values]) => {
      if (values.length > 0) {
        params.set(`options_${key}`, values.join(","))
      }
    })
  }

  const queryString = params.toString()
  return `/categories/${categoryHandle.join("/")}${queryString ? `?${queryString}` : ""}`
}

export default async function CategoryPage({
  params,
  searchParams,
}: CategoryPageProps) {
  const category = await params
  const search = await searchParams
  const page = Number(search.page) || 1
  const limit = 20
  const sort = search.sort || "newest"
  const pricing = await getPricingContext()

  // Get category data from Medusa to get category ID and name
  const categoryData = await getCategoryByHandle(category.category)

  if (!categoryData) {
    notFound()
  }

  // Parse filter params from URL
  const brandIds = search.brand?.split(",").filter(Boolean) || []
  const collectionIds = search.collection?.split(",").filter(Boolean) || []
  const minPrice = search.minPrice ? Number(search.minPrice) : undefined
  const maxPrice = search.maxPrice ? Number(search.maxPrice) : undefined
  const options = parseDynamicOptionParams(search)

  // Search products using Meilisearch with category and additional filters
  const categoryHandle = category.category.join("/")
  const isFilamentCategory = categoryHandle === "filament"
  const [result, filamentCatalogue] = await Promise.all([
    searchProducts({
      page,
      limit,
      sort,
      pricing,
      filters: {
        categoryIds: [categoryData.id],
        brandIds: brandIds.length > 0 ? brandIds : undefined,
        collectionIds: collectionIds.length > 0 ? collectionIds : undefined,
        onSale: search.onSale === "true" ? true : undefined,
        inStock: search.inStock === "true" ? true : undefined,
        minPrice,
        maxPrice,
        options: Object.keys(options).length > 0 ? options : undefined,
      },
    }),
    isFilamentCategory ? getFilamentMixCatalogue(pricing) : Promise.resolve(null),
  ])
  const filamentOfferPanel = filamentCatalogue
    ? <FilamentOfferPanel catalogue={filamentCatalogue} context="category" />
    : null
  const eligibleProductIds = filamentCatalogue?.groups
    .filter(group => group.options.some(option => option.max > 0))
    .map(group => group.id)

  // Format category name from handle
  const categoryName = category.category
    .map((segment) => segment.replace(/-/g, " "))
    .join(" / ")
    .replace(/\b\w/g, (l) => l.toUpperCase())

  // Handle error state
  if (result.error) {
    return (
      <ListingLayout
        header={
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {categoryData.name || categoryName}
              </h1>
              <p className="mt-2 font-mono text-sm text-muted-foreground">
                Unable to load products
              </p>
            </div>
          </div>
        }
        sidebar={null}
      >
        {filamentOfferPanel}
        <ShopErrorState />
      </ListingLayout>
    )
  }

  // Handle empty state
  if (result.products.length === 0) {
    return (
      <ListingLayout
        header={
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {categoryData.name || categoryName}
              </h1>
              <p className="mt-2 font-mono text-sm text-muted-foreground">
                0 products
              </p>
            </div>
            <ShopSort basePath={`/categories/${categoryHandle}`} />
          </div>
        }
        sidebar={
          <CategoryFilters
            categoryId={categoryData.id}
            categoryHandle={categoryHandle}
          />
        }
      >
        {filamentOfferPanel}
        <ShopEmptyState hasActiveFilters={true} />
      </ListingLayout>
    )
  }

  // Transform products for ProductGrid compatibility
  // Note: Meilisearch returns prices in dollars, ProductGrid uses them directly
  const productsForGrid = result.products.map((product) => ({
    id: product.id,
    handle: product.handle,
    title: product.title,
    thumbnail: product.thumbnail,
    variants: product.variants,
    price: product.price,
    currency_code: product.currency_code,
    originalPrice: product.original_price,
    salePrice: product.on_sale ? product.price : undefined,
    discountPercentage: product.discount_percentage,
  }))

  return (
    <ListingLayout
      header={
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {categoryData.name || categoryName}
            </h1>
            <p className="mt-2 font-mono text-sm text-muted-foreground">
              {result.totalCount}{" "}
              {result.totalCount === 1 ? "product" : "products"}
              {result.degradedMode && (
                <span className="ml-2 text-amber-500">(limited results)</span>
              )}
            </p>
          </div>
          <ShopSort basePath={`/categories/${categoryHandle}`} />
        </div>
      }
      sidebar={
        <CategoryFilters
          categoryId={categoryData.id}
          categoryHandle={categoryHandle}
        />
      }
    >
      <div className="space-y-8">
        {filamentOfferPanel}
        <ProductGrid products={productsForGrid} filamentMixProductIds={eligibleProductIds} />

        <ListingPagination
          buildHref={(pageNumber) =>
            buildCategoryUrl(category.category, pageNumber, sort, {
              brand: search.brand,
              collection: search.collection,
              onSale: search.onSale,
              inStock: search.inStock,
              minPrice: search.minPrice,
              maxPrice: search.maxPrice,
              options,
            })
          }
          currentPage={page}
          pageSize={limit}
          totalItems={result.totalCount}
        />
      </div>
    </ListingLayout>
  )
}

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const category = await params
  const categoryData = await getCategoryByHandle(category.category)

  if (!categoryData) {
    return {
      title: "Category Not Found",
    }
  }

  const categoryName = category.category
    .map((segment) => segment.replace(/-/g, " "))
    .join(" / ")

  return {
    title: `${categoryData.name || categoryName} | Category`,
    description: `Browse ${categoryData.name || categoryName} products.`,
  }
}
