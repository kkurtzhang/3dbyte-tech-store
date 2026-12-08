import type { MetadataRoute } from "next";
import { getProductHandles } from "@/lib/medusa/products";
import { getCollections } from "@/lib/medusa/collections";
import { isBlogEnabled } from "@/lib/content/blog-visibility";
import { getSiteUrl, isIndexableSiteUrl, productCanonicalPath } from "@/lib/seo/site-metadata";

const staticRoutes = [
  "/",
  "/shop",
  "/search",
  "/brands",
  "/collections",
  "/bundles",
  "/deals",
  "/docs",
  "/downloads",
  "/guides",
  "/help",
  "/faq",
  "/about",
  "/contact",
  "/shipping",
  "/returns",
  "/track-order",
  "/privacy-policy",
  "/terms-and-conditions",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();

  if (!isIndexableSiteUrl(siteUrl)) {
    return [];
  }

  const now = new Date();
  const enabledStaticRoutes = isBlogEnabled()
    ? [...staticRoutes, "/blog"]
    : staticRoutes;
  const staticEntries: MetadataRoute.Sitemap = enabledStaticRoutes.map(
    (route) => ({
      url: `${siteUrl}${route}`,
      lastModified: now,
    }),
  );

  try {
    const [productHandles, collections] = await Promise.all([
      getProductHandles(),
      getCollections(),
    ]);

    const productEntries: MetadataRoute.Sitemap = productHandles.map((handle) => ({
      url: `${siteUrl}${productCanonicalPath(handle)}`,
      lastModified: now,
    }));

    const collectionEntries: MetadataRoute.Sitemap = collections
      .filter((collection) => collection.handle)
      .map((collection) => ({
        url: `${siteUrl}/collections/${collection.handle}`,
        lastModified: now,
      }));

    return [...staticEntries, ...productEntries, ...collectionEntries];
  } catch {
    return staticEntries;
  }
}
