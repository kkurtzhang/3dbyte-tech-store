import type { NextConfig } from "next";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createMDX from "@next/mdx";
import {
  getAiCatalogueRemotePatterns,
  getAssetImageHostnames,
  getSourceBackedProductImageHostnames,
  getStrapiMediaRemotePatterns,
} from "./src/lib/images/remote-image-config";
import { buildSecurityHeaders } from "./src/lib/security/content-security-policy";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(dirname, "../..");
const nextPackageRoot = path.dirname(
  createRequire(import.meta.url).resolve("next/package.json"),
);
const hasFlagPackageRoot = path.dirname(
  createRequire(path.join(nextPackageRoot, "package.json")).resolve(
    "has-flag/package.json",
  ),
);
// Shared worktree dependencies must stay inside the standalone trace and package.
// An ordinary pnpm/Docker install keeps the existing repository-root layout.
let tracingRoot = repositoryRoot;
while (
  path.relative(tracingRoot, nextPackageRoot) === ".." ||
  path.relative(tracingRoot, nextPackageRoot).startsWith(`..${path.sep}`)
) {
  tracingRoot = path.dirname(tracingRoot);
}

const imageHostnames = getAssetImageHostnames();
const sourceBackedProductImageHostnames =
  getSourceBackedProductImageHostnames();

const nextConfig: NextConfig = {
  output: "standalone",
  // Next 16.3's CLI checker needs an explicit production scope; Jest uses tsconfig.json.
  typescript: {
    tsconfigPath: "tsconfig.build.json",
  },
  outputFileTracingRoot: tracingRoot,
  // Turbopack retains pnpm's hoisted has-flag alias but can omit its target.
  outputFileTracingIncludes: {
    "/*": [
      `${path.relative(dirname, hasFlagPackageRoot).split(path.sep).join("/")}/**/*`,
    ],
  },
  pageExtensions: ["js", "jsx", "mdx", "ts", "tsx"],
  transpilePackages: [
    // next/jest uses this list to transform the ESM-only DOM parser dependencies.
    ...(process.env.NODE_ENV === "test"
      ? ["domutils", "domhandler", "domelementtype", "dom-serializer", "entities"]
      : []),
    "@3dbyte-tech-store/observability",
    "@3dbyte-tech-store/shared-types",
    "@3dbyte-tech-store/shared-utils",
  ],
  async redirects() {
    return [
      {
        source: "/about-us",
        destination: "/about",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders(),
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
      },
      {
        protocol: "https",
        hostname: "medusa-public-images.s3.eu-west-1.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "medusa-server-testing.s3.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "medusa-server-testing.s3.us-east-1.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "3dbyte-tech-dev-store-cms.s3.ap-southeast-2.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "picsum.photos",
      },
      {
        protocol: "https",
        hostname: "placehold.co",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "cdn.shopify.com",
      },
      ...imageHostnames.map((hostname) => ({
        protocol: "https" as const,
        hostname,
      })),
      ...sourceBackedProductImageHostnames.map((hostname) => ({
        protocol: "https" as const,
        hostname,
      })),
      ...getStrapiMediaRemotePatterns(),
      ...getAiCatalogueRemotePatterns(),
    ],
  },
};

const withMDX = createMDX({
  extension: /\.mdx?$/,
  options: {
    rehypePlugins: ["rehype-highlight"],
    remarkPlugins: ["remark-gfm"],
  },
});

export default withMDX(nextConfig);
