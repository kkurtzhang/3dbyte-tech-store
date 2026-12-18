import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { searchProducts } from "@/lib/search/products";

// Force dynamic rendering to prevent caching
export const dynamic = "force-dynamic";
import { ProductGrid } from "@/features/shop/components/product-grid";
import {
  ShopSort,
  type SortOption,
} from "@/features/shop/components/shop-sort";
import { ListingLayout } from "@/components/layout/listing-layout";
import { ListingPagination } from "@/components/layout/listing-pagination";
import { ShopErrorState } from "@/features/shop/components/shop-error-state";
import { ShopEmptyState } from "@/features/shop/components/shop-empty-state";
import {
  copyDynamicOptionParams,
  hasDynamicOptionParams,
  parseDynamicOptionParams,
} from "@/lib/utils/search-params";
import { buildShopUrl, type ShopQueryParams } from "@/lib/utils/url";
import { ShopFilters } from "@/components/filters";
import { getPricingContext } from "@/lib/medusa/regions.server";
import { getFilamentBulkOffer, getFilamentMixCatalogue } from "@/lib/medusa/filament-bulk";
import { FILAMENT_CATEGORY_PATH } from "@/features/filament/lib/mix-catalogue";

interface ShopPageProps {
  searchParams: Promise<{
    page?: string;
    sort?: SortOption;
    category?: string;
    collection?: string;
    q?: string;
    bundle?: string;
    minPrice?: string;
    maxPrice?: string;
    brand?: string;
    onSale?: string;
    inStock?: string;
    // Dynamic options (e.g., options_colour, options_size)
    [key: `options_${string}`]: string | undefined;
  }>;
}

/**
 * Check if any filters are active
 */
function hasActiveFilters(
  params: ShopPageProps["searchParams"] extends Promise<infer T> ? T : never,
  effectiveInStock: boolean
): boolean {
  return (
    !!params.category ||
    !!params.brand ||
    !!params.collection ||
    params.bundle === "true" ||
    params.onSale === "true" ||
    effectiveInStock ||
    !!params.minPrice ||
    !!params.maxPrice ||
    !!params.q ||
    hasDynamicOptionParams(params)
  );
}

/**
 * Build pagination URL preserving all current filter params
 */
function buildPaginationUrl(
  pageNum: number,
  params: Awaited<ShopPageProps["searchParams"]>,
  sort: string
): string {
  const queryParams: ShopQueryParams = {
    q: params.q,
    category: params.category,
    brand: params.brand,
    bundle: params.bundle,
    onSale: params.onSale,
    inStock: params.inStock === "false" ? "false" : undefined,
    minPrice: params.minPrice,
    maxPrice: params.maxPrice,
    sort: sort !== "newest" ? sort : undefined,
    page: pageNum > 1 ? pageNum : undefined,
  };

  copyDynamicOptionParams(params, queryParams as Record<string, string | undefined>);

  return buildShopUrl(queryParams);
}

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const params = await searchParams;
  // Legacy storefront links used the category label rather than a Medusa category ID.
  if (params.category === "Filament") {
    const nextParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key !== "category" && typeof value === "string") nextParams.set(key, value);
    }
    const query = nextParams.toString();
    redirect(query ? `${FILAMENT_CATEGORY_PATH}?${query}` : FILAMENT_CATEGORY_PATH);
  }

  const page = Number(params.page) || 1;
  const limit = 20;
  const sort = params.sort || "newest";
  const effectiveInStock = params.inStock !== "false";
  const pricing = await getPricingContext();

  // Parse category filters
  const categoryIds = params.category?.split(",").filter(Boolean) || [];

  // Parse brand filters
  const brandIds = params.brand?.split(",").filter(Boolean) || [];

  // Parse collection filters
  const collectionIds = params.collection?.split(",").filter(Boolean) || [];

  // Parse price range
  const minPrice = params.minPrice ? Number(params.minPrice) : undefined;
  const maxPrice = params.maxPrice ? Number(params.maxPrice) : undefined;

  // Parse dynamic options from URL
  const options = parseDynamicOptionParams(params);

  // Fetch products from Meilisearch
  const [result, filamentOffer] = await Promise.all([
    searchProducts({
      query: params.q,
      page,
      limit,
      sort,
      pricing,
      filters: {
        categoryIds: categoryIds.length > 0 ? categoryIds : undefined,
        brandIds: brandIds.length > 0 ? brandIds : undefined,
        collectionIds: collectionIds.length > 0 ? collectionIds : undefined,
        isBundle: params.bundle === "true" ? true : undefined,
        onSale: params.onSale === "true" ? true : undefined,
        inStock: effectiveInStock ? true : undefined,
        minPrice,
        maxPrice,
        options: Object.keys(options).length > 0 ? options : undefined,
      },
    }),
    pricing.currency_code === "aud" && pricing.country_code === "au"
      ? getFilamentBulkOffer()
      : Promise.resolve(null),
  ]);

  // Handle error state
  if (result.error) {
    return (
      <ListingLayout
        header={
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">All Products</h1>
              <p className="font-mono text-sm text-muted-foreground">
                Unable to load products
              </p>
            </div>
          </div>
        }
        sidebar={null}
      >
        <ShopErrorState />
      </ListingLayout>
    );
  }

  // Check if any filters are active (for empty state)
  const filtersActive = hasActiveFilters(params, effectiveInStock);

  // Handle empty state
  if (result.products.length === 0) {
    return (
      <ListingLayout
        header={
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">All Products</h1>
              <p className="font-mono text-sm text-muted-foreground">
                0 products
              </p>
            </div>
            <ShopSort />
          </div>
        }
        sidebar={<ShopFilters />}
      >
        <ShopEmptyState hasActiveFilters={filtersActive} />
      </ListingLayout>
    );
  }

  const allowed = new Set(filamentOffer?.product_ids);
  const eligibleProducts = result.products.some(product => allowed.has(product.id))
    ? await getFilamentMixCatalogue(pricing, filamentOffer)
    : null;
  const filamentMixProductIds = eligibleProducts?.groups
    .filter(group => group.options.some(option => option.max > 0))
    .map(group => group.id);

  // Transform products for ProductGrid compatibility
  // Note: Meilisearch returns prices in dollars, ProductGrid uses them directly
  const productsForGrid = result.products.map((product) => ({
    id: product.id,
    handle: product.handle,
    title: product.title,
    thumbnail: product.thumbnail,
    variants: product.variants,
    inventory_quantity: product.inventory_quantity,
    in_stock: product.in_stock,
    price: product.price,
    currency_code: product.currency_code,
    originalPrice: product.original_price,
    salePrice: product.on_sale ? product.price : undefined,
    isBundle: product.is_bundle,
    isPreorder: product.is_preorder,
    preorderAvailableDate: product.preorder_available_date,
    bundleItemCount: product.bundle_item_count,
    bundleItemTitles: product.bundle_item_titles,
    availableInBundlesCount: product.available_in_bundles_count,
    discountPercentage:
      product.discount_percentage,
  }));

  return (
    <ListingLayout
      header={
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">All Products</h1>
            <p className="font-mono text-sm text-muted-foreground">
              {result.totalCount}{" "}
              {result.totalCount === 1 ? "product" : "products"}
              {result.degradedMode && (
                <span className="ml-2 text-amber-500">(limited results)</span>
              )}
            </p>
          </div>
          <ShopSort />
        </div>
      }
      sidebar={<ShopFilters />}
    >
      <div className="space-y-8">
        <ProductGrid
          products={productsForGrid}
          sourceHref="/shop"
          sourceLabel="Shop"
          filamentMixProductIds={filamentMixProductIds}
        />

        <ListingPagination
          buildHref={(pageNumber) => buildPaginationUrl(pageNumber, params, sort)}
          currentPage={page}
          pageSize={limit}
          totalItems={result.totalCount}
        />
      </div>
    </ListingLayout>
  );
}

export async function generateMetadata({
  searchParams,
}: ShopPageProps): Promise<Metadata> {
  const params = await searchParams;

  let title = "All Products | Shop";

  if (params.q) {
    title = `Search: ${params.q} | Shop`;
  } else if (params.category) {
    title = `${params.category} Products | Shop`;
  } else if (params.brand) {
    title = `Brand Products | Shop`;
  } else if (params.onSale === "true") {
    title = "On Sale Products | Shop";
  } else if (params.inStock === "true") {
    title = "In Stock Products | Shop";
  }

  return {
    title,
    description: "Browse our product catalog with advanced filtering options.",
  };
}
