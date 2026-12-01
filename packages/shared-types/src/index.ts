// Shared TypeScript types for 3D Byte Tech Store

// Import Medusa types as needed to avoid conflicts
// You can import directly from @medusajs/types in your apps when needed

// Export JS SDK client
export { default as MedusaSdkClient } from "@medusajs/js-sdk";

// Meilisearch types
export * from "./meilisearch";

// Shipping types
export * from "./shipping";
export type {
  KnowledgeFact,
  KnowledgeBinding,
  KnowledgeDocumentBody,
  ApprovedKnowledgeDocument,
  KnowledgeRetrievalAvailability,
  KnowledgeReferenceCard,
} from "./knowledge-reference";

// Custom shared types
export interface StoreConfig {
  name: string;
  description: string;
  url: string;
  currency: string;
  supportedCountries: string[];
}

export interface ApiResponse<T = any> {
  data: T;
  status: number;
  message?: string;
}

export interface PaginationParams {
  page?: number;
  limit?: number;
  offset?: number;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    offset: number;
    total: number;
    totalPages: number;
  };
}

// Product related types
export interface ProductOption {
  id: string;
  title: string;
  values: string[];
}

export interface ProductVariant {
  id: string;
  title: string;
  sku: string;
  price: number;
  compareAtPrice?: number;
  inventoryQuantity: number;
  options: Record<string, string>;
  requiresShipping?: boolean;
}

export interface Brand {
  id: string;
  name: string;
  handle: string;
  description?: string;
  logo?: string;
  product_count?: number;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

// Order related types
export interface Address {
  firstName: string;
  lastName: string;
  company?: string;
  address1: string;
  address2?: string;
  city: string;
  province?: string;
  country: string;
  postalCode: string;
  phone?: string;
}

export interface Customer {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  addresses?: Address[];
}

// Error types
export interface ApiError {
  code: string;
  message: string;
  field?: string;
}

export type {
  ProductSearchMode,
  ProductSearchStatus,
  ProductSearchSummary,
  AssistantProductAction,
  AssistantProductSearchEvent,
} from "./assistant-products";
export type { AssistantSupportPreview, AssistantSupportResult } from "./assistant-support";

export * from "./support-delivery";

export type FilamentBulkOffer = {
  tiers: Array<{ minimum: number; discount_percent: number }>
  product_ids: string[]
  variant_ids: string[]
}
