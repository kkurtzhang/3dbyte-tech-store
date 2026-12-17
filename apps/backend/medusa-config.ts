import type { Context, OrderTypes } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  loadEnv,
  defineConfig,
  Modules,
} from "@medusajs/framework/utils";
import { customSchema } from "./src/custom-index-schema";
import { generateOrderCustomDisplayId } from "./src/lib/order-display-id";
import {
  buildMedusaHttpConfig,
  isCommercePreview,
  getMedusaStripeOptions,
  getPreviewStripeEventBusOptions,
} from "./src/lib/medusa-runtime-config";
import { getAdminFeedNotificationProvider } from "./src/modules/admin-feed-notification/config";
import { getMaildevNotificationProvider } from "./src/modules/maildev-notification/config";
import { getResendNotificationProvider } from "./src/modules/resend-notification/config";

loadEnv(process.env.NODE_ENV || "development", process.cwd());

const maildevNotificationProvider = getMaildevNotificationProvider();
const emailNotificationProvider = isCommercePreview()
  ? {
      resolve: "./src/modules/preview-mail-notification",
      id: "preview-mail",
      options: { channels: ["email"] },
    }
  : getResendNotificationProvider() || maildevNotificationProvider;
const notificationProviders = [
  getAdminFeedNotificationProvider(),
  ...(emailNotificationProvider ? [emailNotificationProvider] : []),
];

const googleAuthProvider =
  process.env.GOOGLE_CLIENT_ID &&
  process.env.GOOGLE_CLIENT_SECRET &&
  process.env.GOOGLE_CALLBACK_URL
    ? {
        resolve: "@medusajs/medusa/auth-google",
        id: "google",
        options: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          callbackUrl: process.env.GOOGLE_CALLBACK_URL,
        },
      }
    : null;

const authProviders = [
  {
    resolve: "@medusajs/medusa/auth-emailpass",
    id: "emailpass",
  },
  ...(googleAuthProvider ? [googleAuthProvider] : []),
];

const medusaHttpConfig = buildMedusaHttpConfig();
const stripe = getMedusaStripeOptions();
const sandboxEventBus = getPreviewStripeEventBusOptions();

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    workerMode:
      (process.env.MEDUSA_WORKER_MODE as "shared" | "worker" | "server") ||
      "server",
    http: medusaHttpConfig,
    redisUrl: process.env.REDIS_URL,
  },
  admin: {
    disable: process.env.DISABLE_MEDUSA_ADMIN === "true",
    backendUrl: process.env.MEDUSA_BACKEND_URL,
  },
  modules: [
    ...(sandboxEventBus ? [{
      resolve: "@medusajs/medusa/event-bus-redis",
      options: sandboxEventBus,
    }] : []),
    {
      resolve: "@medusajs/medusa/locking",
      options: { providers: [{ resolve: "@medusajs/medusa/locking-postgres", id: "locking-postgres", is_default: true }] },
    },
    {
      key: Modules.ORDER,
      options: {
        generateCustomDisplayId: async (
          _order: OrderTypes.CreateOrderDTO,
          _sharedContext: Context,
        ): Promise<string> => generateOrderCustomDisplayId(),
      },
    },
    {
      resolve: "./src/modules/strapi",
      options: {
        apiUrl:
          process.env.STRAPI_API_URL ||
          process.env.STRAPI_URL ||
          "http://localhost:1337",
        apiToken: process.env.STRAPI_API_TOKEN || "",
      },
    },
    {
      resolve: "@medusajs/medusa/file",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/file-s3",
            id: "s3",
            options: {
              file_url: process.env.S3_FILE_URL,
              access_key_id: process.env.S3_ACCESS_KEY_ID,
              secret_access_key: process.env.S3_SECRET_ACCESS_KEY,
              region: process.env.S3_REGION,
              bucket: process.env.S3_BUCKET,
              endpoint: process.env.S3_ENDPOINT,
              prefix: process.env.S3_ROOTPATH,
              // other options...
            },
          },
        ],
      },
    },
    {
      resolve: "./src/modules/brand",
    },
    {
      resolve: "./src/modules/preorder",
    },
    {
      resolve: "./src/modules/bundled-product",
    },
    {
      resolve: "./src/modules/wishlist",
    },
    {
      resolve: "./src/modules/waitlist",
    },
    {
      resolve: "./src/modules/support-ticket",
      // Pinned modules-sdk patch: concurrent DDL must not hold an outer snapshot.
      options: { migrationLock: "session" },
    },
    {
      resolve: "./src/modules/ai-product-draft",
    },
    {
      resolve: "./src/modules/account-coordination",
    },
    {
      resolve: "./src/modules/product-files",
    },
    {
      resolve: "./src/modules/reviews",
    },
    {
      resolve: "./src/modules/newsletter",
    },
    {
      resolve: "./src/modules/email-settings",
    },
    {
      resolve: "@medusajs/medusa/auth",
      dependencies: [Modules.CACHE, ContainerRegistrationKeys.LOGGER],
      options: {
        mfa: {
          encryption_key: process.env.AUTH_MFA_ENCRYPTION_KEY,
        },
        providers: authProviders,
      },
    },
    ...(notificationProviders.length
      ? [
          {
            resolve: "@medusajs/medusa/notification",
            options: {
              providers: notificationProviders,
            },
          },
        ]
      : []),
    {
      resolve: "./src/modules/meilisearch",
      options: {
        host: process.env.MEILISEARCH_HOST || "http://localhost:7700",
        apiKey: process.env.MEILISEARCH_BACKEND_API_KEY || "",
        productIndexName:
          process.env.MEILISEARCH_PRODUCT_INDEX_NAME || "products",
        categoryIndexName:
          process.env.MEILISEARCH_CATEGORY_INDEX_NAME || "categories",
        brandIndexName: process.env.MEILISEARCH_BRAND_INDEX_NAME || "brands",
        addressIndexName:
          process.env.MEILISEARCH_ADDRESS_INDEX_NAME || "addresses",
        localityIndexName:
          process.env.MEILISEARCH_LOCALITY_INDEX_NAME || "localities",
        knowledgeReferenceIndexName:
          process.env.MEILISEARCH_KNOWLEDGE_REFERENCE_INDEX_NAME || "stg_knowledge_references",
        productDocumentIndexName:
          process.env.MEILISEARCH_PRODUCT_DOCUMENT_INDEX_NAME ||
          "product_documents_public",
      },
    },
    {
      resolve: "./src/modules/karrio",
      options: {
        apiUrl: process.env.KARRIO_API_URL || "http://localhost:5002",
        apiKey: process.env.KARRIO_API_KEY || "",
        testMode: process.env.KARRIO_TEST_MODE === "true",
      },
    },
    {
      resolve: "@medusajs/medusa/fulfillment",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/fulfillment-manual",
            id: "manual",
          },
          {
            resolve: "./src/modules/karrio-fulfillment",
            id: "karrio",
            options: {
              apiUrl: process.env.KARRIO_API_URL || "http://localhost:5002",
              apiKey: process.env.KARRIO_API_KEY || "",
              testMode: process.env.KARRIO_TEST_MODE === "true",
            },
          },
        ],
      },
    },
    {
      resolve: "@medusajs/payment",
      options: {
        providers: stripe ? [
          {
            resolve: "@medusajs/payment-stripe",
            id: "stripe",
            options: stripe,
          },
        ] : [],
      },
    },
    // {
    //   resolve: "@medusajs/index",
    //   options: {
    //     schema: customSchema,
    //   },
    // },
  ],
  plugins: [
    {
      resolve: "@medusajs/draft-order",
      options: {},
    },
    // {
    //   resolve: "@lodashventure/medusa-media-manager",
    //   options: {
    //     storage: {
    //       driver: "s3",
    //       bucket: process.env.MEDIA_BUCKET,
    //       region: process.env.MEDIA_REGION,
    //       publicCdn: process.env.MEDIA_ENDPOINT,
    //       signed: { enabled: true, ttlSeconds: 3600 },
    //     },
    //     presets: [
    //       { name: "thumbnail", width: 200, height: 200, fit: "cover" },
    //       { name: "small", width: 640 },
    //       { name: "medium", width: 1024 },
    //       { name: "large", width: 1600 },
    //     ],
    //     generate: { mode: "eager" },
    //     svg: { sanitize: true },
    //     moderation: { enabled: true },
    //     rbac: { deleteRequiresNoUsage: true },
    //   },
    // },
  ],
});
