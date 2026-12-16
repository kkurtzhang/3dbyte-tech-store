import { getStrapiServerConfig, strapiClient } from "../client"

jest.mock("server-only", () => ({}), { virtual: true })

const mockFetch = jest.fn()

describe("strapiClient", () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ data: { id: 1 } }),
    })
    global.fetch = mockFetch
    strapiClient.baseUrl = "https://cms.example.com"
    strapiClient.token = undefined
    strapiClient.preview = false
  })

  it("does not combine no-store requests with default revalidation", async () => {
    await strapiClient.fetch("/homepage", {
      cache: "no-store",
      tags: ["homepage"],
    })

    expect(mockFetch).toHaveBeenCalledWith(
      "https://cms.example.com/api/homepage",
      expect.objectContaining({
        cache: "no-store",
        next: {
          tags: ["homepage"],
        },
      })
    )
  })
  it("uses the private CMS origin and runtime token only for preview server fetch", async () => {
    Object.assign(strapiClient, getStrapiServerConfig({
      APP_ENV: "commerce-preview",
      STRAPI_SERVER_URL: "http://cms:1337",
      NEXT_PUBLIC_STRAPI_URL: "https://protected-cms.example.invalid",
      STRAPI_READ_TOKEN: "synthetic-server-only",
      NEXT_PUBLIC_STRAPI_READ_TOKEN: "ignored-preview-browser-value",
    }))
    await strapiClient.fetch("/homepage")
    expect(mockFetch).toHaveBeenCalledWith("http://cms:1337/api/homepage", expect.objectContaining({
      redirect: "error",
      headers: expect.objectContaining({ Authorization: "Bearer synthetic-server-only" }),
    }))
  })

  it.each([undefined, "https://protected-cms.example.invalid"])(
    "falls back to no CMS request in preview when the internal option is absent or invalid",
    async (internal) => {
      Object.assign(strapiClient, getStrapiServerConfig({
        NEXT_PUBLIC_SITE_URL: "https://commerce-preview.3dbytetech.com.au",
        STRAPI_SERVER_URL: internal,
        NEXT_PUBLIC_STRAPI_URL: "https://protected-cms.example.invalid",
        NEXT_PUBLIC_STRAPI_READ_TOKEN: "ignored-preview-browser-value",
      }))
      expect(strapiClient.token).toBeUndefined()
      await expect(strapiClient.fetch("/homepage")).rejects.toThrow("requires its internal Strapi origin")
      expect(mockFetch).not.toHaveBeenCalled()
    },
  )

  it("keeps the existing public CMS destination outside preview", () => {
    const config = getStrapiServerConfig({
      APP_ENV: "production",
      NEXT_PUBLIC_SITE_URL: "https://store.3dbytetech.com.au",
      STRAPI_SERVER_URL: "http://cms:1337",
      NEXT_PUBLIC_STRAPI_URL: "https://cms.3dbytetech.com.au",
      NEXT_PUBLIC_STRAPI_READ_TOKEN: "synthetic-existing-value",
    })
    expect(config).toEqual({ preview: false, baseUrl: "https://cms.3dbytetech.com.au", token: "synthetic-existing-value" })
  })

})
