import "server-only"

function withoutRevalidate<T extends { revalidate?: unknown } | undefined>(
  options: T
) {
  if (!options) {
    return undefined
  }

  const { revalidate: _revalidate, ...optionsWithoutRevalidate } = options

  return optionsWithoutRevalidate
}

const PREVIEW_ORIGIN = "https://commerce-preview.3dbytetech.com.au"
const PREVIEW_INTERNAL_CMS = "http://cms:1337"

export function getStrapiServerConfig(env: Partial<NodeJS.ProcessEnv> = process.env) {
  // The exact public origin also marks preview during an offline Next build,
  // where Coolify's runtime APP_ENV is not necessarily available.
  const preview =
    env.APP_ENV === "commerce-preview" ||
    env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") === PREVIEW_ORIGIN

  if (preview) {
    return {
      preview,
      baseUrl: env.STRAPI_SERVER_URL === PREVIEW_INTERNAL_CMS ? PREVIEW_INTERNAL_CMS : "",
      token: env.STRAPI_READ_TOKEN,
    }
  }
  return {
    preview,
    baseUrl: env.NEXT_PUBLIC_STRAPI_URL || "http://localhost:1337",
    token: env.STRAPI_READ_TOKEN || env.NEXT_PUBLIC_STRAPI_READ_TOKEN,
  }
}

export const strapiClient = {
  ...getStrapiServerConfig({
    APP_ENV: process.env.APP_ENV,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    STRAPI_SERVER_URL: process.env.STRAPI_SERVER_URL,
    STRAPI_READ_TOKEN: process.env.STRAPI_READ_TOKEN,
    NEXT_PUBLIC_STRAPI_URL: process.env.NEXT_PUBLIC_STRAPI_URL,
    NEXT_PUBLIC_STRAPI_READ_TOKEN: process.env.NEXT_PUBLIC_STRAPI_READ_TOKEN,
  }),

  async fetch<T>(endpoint: string, options?: RequestInit & { tags?: string[] }): Promise<T> {
    if (this.preview && this.baseUrl !== PREVIEW_INTERNAL_CMS) {
      throw new Error("Commerce preview requires its internal Strapi origin")
    }
    const url = `${this.baseUrl}/api${endpoint}`
    const { tags, ...fetchOptions } = options || {}
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    }

    if (fetchOptions?.headers) {
      Object.assign(headers, fetchOptions.headers as Record<string, string>)
    }

    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`
    }

    const nextOptions =
      fetchOptions.cache === "no-store"
        ? {
            tags,
            ...withoutRevalidate(fetchOptions.next),
          }
        : {
            revalidate: 3600,
            tags,
            ...fetchOptions.next,
          }

    const response = await fetch(url, {
      ...fetchOptions,
      ...(this.preview ? { redirect: "error" as const } : {}),
      headers,
      next: nextOptions,
    })

    if (!response.ok) {
      throw new Error(`Strapi fetch failed: ${response.statusText} (${response.status})`)
    }

    return response.json()
  },
}
