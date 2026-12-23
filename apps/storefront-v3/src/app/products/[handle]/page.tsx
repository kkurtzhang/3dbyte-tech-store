import { notFound } from "next/navigation"
import { getProductByHandle, getProductHandles } from "@/lib/medusa/products"
import { ProductTemplate } from "@/features/product/templates/product-template"
import { loadProductPageData } from "@/features/product/lib/load-product-page-data"
import { Metadata } from "next"
import { getProductPath } from "@/lib/medusa/bundles"
import type { ProductSourceContext } from "@/features/product/lib/product-detail-content"
import { getPricingContext } from "@/lib/medusa/regions.server"
import { getFilamentBulkOffer, getFilamentMixCatalogue } from "@/lib/medusa/filament-bulk"

// Revalidate every hour
export const revalidate = 3600
export const dynamic = "force-dynamic"

export async function generateStaticParams() {
  const handles = await getProductHandles()
  return handles.map((handle) => ({
    handle,
  }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>
}): Promise<Metadata> {
  const { handle } = await params
  const product = await getProductByHandle(handle)

  if (!product) {
    return {
      title: "Product Not Found",
    }
  }

  const description =
    product.description?.trim() ||
    `View ${product.title} details at 3D Byte Tech Store.`

  return {
    title: product.title,
    alternates: { canonical: getProductPath(handle) },
    description,
    openGraph: {
      title: product.title,
      description,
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
  const pricing = await getPricingContext()
  const [pageData, offer] = await Promise.all([
    loadProductPageData(handle, pricing),
    pricing.currency_code === "aud" && pricing.country_code === "au"
      ? getFilamentBulkOffer()
      : Promise.resolve(null),
  ])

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

  const sourceContext: ProductSourceContext | null =
    from && fromLabel
      ? {
          href: from,
          label: fromLabel,
        }
      : null

  const filamentCatalogue = pageData.status === "live" && !pageData.bundleProduct &&
    offer?.product_ids.includes(pageData.product.id)
    ? await getFilamentMixCatalogue(pricing, offer)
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
      filamentCatalogue={filamentCatalogue}
    />
  )
}
