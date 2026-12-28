import { notFound } from "next/navigation"
import { getProductHandles } from "@/lib/medusa/products"
import { ProductTemplate } from "@/features/product/templates/product-template"
import { getDetailPricing, getDetailSummary, readDetail } from "@/features/product/lib/detail-availability"
import { readOptionalOffer } from "@/lib/medusa/read-deadline"
import { ProductUnavailable } from "@/features/product/components/product-unavailable"
import { Metadata } from "next"
import { getProductPath } from "@/lib/medusa/bundles"
import type { ProductSourceContext } from "@/features/product/lib/product-detail-content"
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
  const summary = await getDetailSummary(handle)
  if (summary.status === "unavailable") {
    return { title: "Product details temporarily unavailable" }
  }
  const product = summary.status === "not_found" ? null : summary.product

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
  const pricing = await getDetailPricing()
  if (!pricing) {
    const summary = await getDetailSummary(handle)
    if (summary.status === "not_found") notFound()
    return <ProductUnavailable title={"product" in summary ? summary.product.title : undefined} />
  }
  const [pageData, offer] = await Promise.all([
    readDetail(handle, pricing),
    pricing.currency_code === "aud" && pricing.country_code === "au"
      ? readOptionalOffer(getFilamentBulkOffer())
      : Promise.resolve(null),
  ])

  if (!pageData) {
    notFound()
  }

  if (pageData.status === "unavailable") return <ProductUnavailable />
  if (pageData.bundleLink && !pageData.bundleProduct) {
    return <ProductUnavailable title={pageData.product.title} />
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
    ? await readOptionalOffer(getFilamentMixCatalogue(pricing, offer))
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
