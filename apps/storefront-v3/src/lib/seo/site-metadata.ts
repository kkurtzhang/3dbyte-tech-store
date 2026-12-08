import type { Metadata } from "next"

const DEFAULT_SITE_URL = "https://store.3dbytetech.com.au"
const SITE_NAME = "3D Byte Tech Store"
const DEFAULT_TITLE = "3D Byte Tech Store - Premium 3D Printing Supplies"
const DEFAULT_DESCRIPTION =
  "High-performance filaments, precision hardware, and practical 3D printing tools for makers and engineers."
const DEFAULT_SOCIAL_IMAGE = "/brand/social/og-image-1200x630.png"
const INDEXABLE_HOSTNAMES = new Set(["store.3dbytetech.com.au"])

type SiteMetadataEnv = Record<string, string | undefined>

function stripTrailingSlash(value: string) {
  return value.replace(/\/$/, "")
}

function getHostname(siteUrl: string) {
  try {
    return new URL(siteUrl).hostname.toLowerCase()
  } catch {
    return ""
  }
}

export function getSiteUrl(env: SiteMetadataEnv = process.env) {
  return stripTrailingSlash(env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL)
}

export function isIndexableSiteUrl(siteUrl = getSiteUrl()) {
  return INDEXABLE_HOSTNAMES.has(getHostname(siteUrl))
}

export function buildRobotsDirective(
  siteUrl = getSiteUrl()
): Metadata["robots"] {
  if (!isIndexableSiteUrl(siteUrl)) {
    return {
      index: false,
      follow: false,
      googleBot: {
        index: false,
        follow: false,
        noimageindex: true,
      },
    }
  }

  return {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  }
}

export function productCanonicalPath(handle: string) {
  return `/products/${encodeURIComponent(handle)}`
}

export function buildRootMetadata(
  env: SiteMetadataEnv = process.env
): Metadata {
  const siteUrl = getSiteUrl(env)

  return {
    metadataBase: new URL(`${siteUrl}/`),
    applicationName: SITE_NAME,
    title: {
      template: `%s | ${SITE_NAME}`,
      default: DEFAULT_TITLE,
    },
    description: DEFAULT_DESCRIPTION,
    icons: {
      icon: [
        { url: "/favicons/favicon.ico", sizes: "any" },
        { url: "/favicons/favicon.svg", type: "image/svg+xml" },
        {
          url: "/favicons/favicon-32x32.png",
          sizes: "32x32",
          type: "image/png",
        },
      ],
      apple: "/favicons/apple-touch-icon.png",
      other: [
        {
          rel: "mask-icon",
          url: "/favicons/safari-pinned-tab.svg",
          color: "#0A6EFF",
        },
      ],
    },
    manifest: "/favicons/site.webmanifest",
    robots: buildRobotsDirective(siteUrl),
    openGraph: {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      siteName: SITE_NAME,
      type: "website",
      images: [
        {
          url: DEFAULT_SOCIAL_IMAGE,
          width: 1200,
          height: 630,
          alt: "3D Byte Tech Store brand preview",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      images: [DEFAULT_SOCIAL_IMAGE],
    },
  }
}
