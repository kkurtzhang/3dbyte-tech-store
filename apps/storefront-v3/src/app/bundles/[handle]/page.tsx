import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { ProductTemplate } from "@/features/product/templates/product-template"
import { getDetailPricing, getDetailSummary, readDetail } from "@/features/product/lib/detail-availability"
import { ProductUnavailable } from "@/features/product/components/product-unavailable"
import { getBundleLink, getProductPath } from "@/lib/medusa/bundles"

export const revalidate = 3600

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

  if (!product || (summary.status === "live" && !getBundleLink(product))) {
    return {
      title: "Bundle Not Found",
    }
  }

  const description =
    product.description?.trim() ||
    `View ${product.title} bundle details at 3D Byte Tech Store.`

  return {
    title: `${product.title} Bundle`,
    alternates: { canonical: getProductPath(handle, true) },
    description,
    openGraph: {
      title: `${product.title} Bundle`,
      description,
      images: product.thumbnail ? [product.thumbnail] : [],
    },
  }
}

export default async function BundleProductPage({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  const { handle } = await params
  const pricing = await getDetailPricing()
  if (!pricing) {
    const summary = await getDetailSummary(handle)
    if (summary.status === "not_found") notFound()
    return <ProductUnavailable title={"product" in summary ? summary.product.title : undefined} />
  }
  const pageData = await readDetail(handle, pricing)

  if (!pageData) notFound()
  if (pageData.status === "unavailable") return <ProductUnavailable />
  if (pageData.status === "cached_read_only") {
    return <ProductUnavailable title={pageData.product.title} />
  }
  if (!pageData.bundleLink) notFound()
  if (!pageData.bundleProduct) return <ProductUnavailable title={pageData.product.title} />

  return (
    <Suspense
      fallback={
        <div className="container py-12 animate-pulse">
          <div className="h-96 rounded-sm bg-muted"></div>
        </div>
      }
    >
      <ProductTemplate
        product={pageData.product}
        richDescription={pageData.richDescription}
        variantImageUrls={pageData.variantImageUrls}
        bundleProduct={pageData.bundleProduct}
        availableInBundles={pageData.availableInBundles}
      />
    </Suspense>
  )
}
