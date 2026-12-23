import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { ProductTemplate } from "@/features/product/templates/product-template"
import { loadProductPageData } from "@/features/product/lib/load-product-page-data"
import { getBundleLink, getProductPath } from "@/lib/medusa/bundles"
import { getProductByHandle } from "@/lib/medusa/products"
import { getPricingContext } from "@/lib/medusa/regions.server"

export const revalidate = 3600

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>
}): Promise<Metadata> {
  const { handle } = await params
  const product = await getProductByHandle(handle)

  if (!product || !getBundleLink(product)) {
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
  const pricing = await getPricingContext()
  const pageData = await loadProductPageData(handle, pricing)

  if (!pageData || pageData.status === "unavailable") {
    notFound()
  }

  if (!pageData.bundleLink || !pageData.bundleProduct) {
    notFound()
  }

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
        readOnly={pageData.status === "cached_read_only"}
      />
    </Suspense>
  )
}
