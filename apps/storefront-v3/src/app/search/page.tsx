import { isPreviewBrowseIngress } from "@/lib/commerce-preview/browse-ingress";
import { PreviewSearchFilters, previewAvailabilityUrl } from "@/features/search/components/preview-search-filters";
import { SearchInput } from "@/features/search/components/search-input";
import { SearchResults } from "@/features/search/components/search-results";
import { searchProducts, type ProductSearchParams } from "@/lib/search/products";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ListingLayout } from "@/components/layout/listing-layout";
import { SearchFilters } from "@/components/filters";
import { ShopSort, type SortOption } from "@/features/shop/components/shop-sort";
import { parseDynamicOptionParams } from "@/lib/utils/search-params";
import { getPricingContext } from "@/lib/medusa/regions.server";

interface SearchPageProps {
  searchParams: Promise<{
    q?: string;
    category?: string;
    brand?: string;
    collection?: string;
    bundle?: string;
    onSale?: string;
    inStock?: string;
    minPrice?: string;
    maxPrice?: string;
    sort?: SortOption;
    // Dynamic options (e.g., options_colour, options_size)
    [key: `options_${string}`]: string | undefined;
  }>;
}

function normalizeSearchQuery(query?: string) {
  return query?.trim().replace(/\s+/g, " ").slice(0, 80) || ""
}

export async function generateMetadata({
  searchParams,
}: Pick<SearchPageProps, "searchParams">): Promise<Metadata> {
  const params = await searchParams
  const query = normalizeSearchQuery(params.q)

  if (!query) {
    return {
      title: "Search products",
      description: "Search 3D printing products, brands, materials, and parts.",
    }
  }

  return {
    title: `Search results for "${query}"`,
    description: `Search results for ${query} at 3D Byte Tech Store.`,
  }
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const browseOnly = isPreviewBrowseIngress(process.env);
  const query = normalizeSearchQuery(params.q);
  const sort = params.sort || "newest";
  const effectiveInStock = params.inStock !== "false";
  const previewInStockOnly = params.inStock === "true";
  const pricing = await getPricingContext();

  // Parse filters from searchParams for initial fetch
  const categoryIds = params.category?.split(",").filter(Boolean) || [];
  const brandIds = params.brand?.split(",").filter(Boolean) || [];
  const collectionIds = params.collection?.split(",").filter(Boolean) || [];

  // Parse dynamic options from URL
  const dynamicOptions = parseDynamicOptionParams(params);

  // Build search params using the working lib/search/products interface
  const searchRequest: ProductSearchParams = {
    query,
    sort: browseOnly ? undefined : sort,
    limit: 20,
    pricing,
    includeFacets: browseOnly ? false : undefined,
    filters: browseOnly ? undefined : {
      categoryIds: categoryIds.length > 0 ? categoryIds : undefined,
      brandIds: brandIds.length > 0 ? brandIds : undefined,
      collectionIds: collectionIds.length > 0 ? collectionIds : undefined,
      isBundle: params.bundle === "true" ? true : undefined,
      onSale: params.onSale === "true" ? true : undefined,
      inStock: effectiveInStock ? true : undefined,
      minPrice: params.minPrice ? Number(params.minPrice) : undefined,
      maxPrice: params.maxPrice ? Number(params.maxPrice) : undefined,
      options: Object.keys(dynamicOptions).length > 0 ? dynamicOptions : undefined,
    }
  };

  const result = await searchProducts(searchRequest);

  const { degradedMode } = result;
  const previewProducts = browseOnly
    ? result.products.filter((product) => product.handle === "commerce-preview-smoke")
    : [];
  const rawProducts = browseOnly
    ? previewProducts.filter((product) => !previewInStockOnly || product.in_stock === true)
    : result.products;
  const totalCount = browseOnly ? rawProducts.length : result.totalCount;
  const hasKnownAvailability = previewProducts.some((product) => typeof product.in_stock === "boolean");

  // Transform ProductHit[] to format expected by ProductCard
  const products = rawProducts.map((p) => ({
    id: p.id,
    handle: p.handle,
    title: p.title,
    thumbnail: p.thumbnail || "",
    price: {
      amount: p.price ?? 0,
      currency_code: p.currency_code,
    },
    originalPrice: p.original_price,
    discountPercentage: p.discount_percentage,
    isBundle: p.is_bundle,
    isPreorder: p.is_preorder,
    preorderAvailableDate: p.preorder_available_date,
    bundleItemCount: p.bundle_item_count,
    bundleItemTitles: p.bundle_item_titles,
    availableInBundlesCount: p.available_in_bundles_count,
    inventory_quantity: p.inventory_quantity,
    in_stock: p.in_stock,
  }));

  return (
    <ListingLayout
      header={
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              {query ? `Search: "${query}"` : "All Products"}
            </h1>
            <p className="text-muted-foreground font-mono text-sm">
              {totalCount} {totalCount === 1 ? "product" : "products"} found
              {degradedMode && (
                <span className="ml-2 text-amber-500">(limited results)</span>
              )}
            </p>
          </div>
          <div className="flex w-full items-center gap-2 md:w-auto">
            <div className="flex-1 md:flex-none">
              <SearchInput browseOnly={browseOnly} />
            </div>
            {!browseOnly && <ShopSort basePath="/search" />}
          </div>
        </div>
      }
      mobileFilterResetUrl={browseOnly ? previewAvailabilityUrl(query, false) : undefined}
      sidebar={browseOnly ? (
        <PreviewSearchFilters
          query={query}
          inStockOnly={previewInStockOnly}
          hasKnownAvailability={hasKnownAvailability}
          unavailable={result.error}
        />
      ) : (
        <Suspense fallback={<div className="space-y-4"><div className="h-20 animate-pulse bg-muted/20" /><div className="h-20 animate-pulse bg-muted/20" /><div className="h-20 animate-pulse bg-muted/20" /></div>}>
          <SearchFilters searchQuery={query} />
        </Suspense>
      )}
    >
      <div className="flex-1">
        <div role="status" aria-live="polite" className="sr-only">
          {query ? `Showing results for "${query}"` : "Browse all products"}
        </div>
        <Suspense fallback={<div className="h-96 animate-pulse bg-muted/20" />}>
          <SearchResults initialHits={products} initialQuery={query} browseOnly={browseOnly} />
        </Suspense>
      </div>
    </ListingLayout>
  );
}
