import { notFound } from "next/navigation"
import { cache } from "react"
import { getProductHandles } from "@/lib/medusa/products"
import { ProductTemplate } from "@/features/product/templates/product-template"
import { loadProductPageData } from "@/features/product/lib/load-product-page-data"
import { Metadata } from "next"
import type { ProductSourceContext } from "@/features/product/lib/product-detail-content"
import { productCanonicalPath } from "@/lib/seo/site-metadata"
import { getPricingContext } from "@/lib/medusa/regions.server"
import { isPreviewBrowseIngress } from "@/lib/commerce-preview/browse-ingress"
import { getVariantPriceDisplay } from "@/lib/util/preorder-pricing"
import { formatCustomerPrice } from "@/lib/pricing/customer-pricing"

// Revalidate every hour
export const revalidate = 3600
export const dynamic = "force-dynamic"

export async function generateStaticParams() {
  const handles = await getProductHandles()
  return handles.map((handle) => ({
    handle,
  }))
}

// Share a single region-aware catalogue read for this request only.
const readProductPage = cache(async (handle: string) =>
  loadProductPageData(handle, await getPricingContext())
)

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>
}): Promise<Metadata> {
  const { handle } = await params
  const pageData = await readProductPage(handle)

  if (!pageData) {
    return {
      title: "Product Not Found",
    }
  }

  if (pageData.status === "unavailable") {
    return { title: "Product catalogue temporarily unavailable" }
  }

  const { product } = pageData
  const canonical = productCanonicalPath(handle)

  return {
    alternates: { canonical },
    title: product.title,
    description: product.description,
    openGraph: {
      url: canonical,
      title: product.title,
      description: product.description || undefined,
      images: product.thumbnail ? [product.thumbnail] : [],
    },
  }
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>
  searchParams: Promise<{ from?: string; fromLabel?: string }>
}) {
  const { handle } = await params
  const { from, fromLabel } = await searchParams
  const pageData = await readProductPage(handle)

  if (!pageData) {
    notFound()
  }

  if (pageData.status === "unavailable") {
    return (
      <main className="container py-20 text-center">
        <h1 className="text-2xl font-semibold">Product catalogue temporarily unavailable</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          We could not load live or cached product information. Please try again shortly.
        </p>
      </main>
    )
  }

  if (isPreviewBrowseIngress(process.env)) {
    const price = pageData.status === "live"
      ? getVariantPriceDisplay(pageData.product.variants?.[0])?.price
      : undefined
    return (
      <main className="container space-y-4 py-12">
        <h1 className="text-3xl font-semibold">{pageData.product.title}</h1>
        {price && <p>{formatCustomerPrice(price.amount, price.currency_code)}</p>}
        <p role="status">Preview only. This sample product is not available for purchase.</p>
      </main>
    )
  }

  const sourceContext: ProductSourceContext | null =
    from && fromLabel
      ? {
          href: from,
          label: fromLabel,
        }
      : null

  return (
    <ProductTemplate
      product={pageData.product}
      richDescription={pageData.richDescription}
      variantImageUrls={pageData.variantImageUrls}
      bundleProduct={pageData.bundleProduct}
      availableInBundles={pageData.availableInBundles}
      sourceContext={sourceContext}
      productDocuments={pageData.productDocuments}
      readOnly={pageData.status === "cached_read_only"}
    />
  )
}
