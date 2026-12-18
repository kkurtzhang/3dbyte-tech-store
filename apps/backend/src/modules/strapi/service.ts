import { Logger } from "@medusajs/framework/types";
import type { KnowledgeProductDocument } from "../../lib/product-document-knowledge/contract";
import { readPublicProductDocuments } from "./public-product-documents";
import { verifiedReferenceDocument } from "../../lib/knowledge-reference/contract";
import {
  knowledgeDigest,
  knowledgeIdentifier,
} from "@3dbyte-tech-store/shared-utils/src/knowledge-reference.cjs";
import {
  normalizeStrapiProductDocument,
  type PublicProductDocument,
} from "../product-files/utils/public-documents";

class StrapiHttpError extends Error {
  constructor(readonly status: number, detail: string) {
    super(`Strapi API error: ${status} - ${detail}`);
  }
}

type InjectedDependencies = {
  logger: Logger;
};

interface StrapiConfig {
  apiUrl: string;
  apiToken: string;
}

interface StrapiRequestOptions extends RequestInit {
  suppressErrorLog?: boolean;
  useAuth?: boolean;
}

interface ListProductDocumentsOptions {
  includeKnowledge?: boolean;
  documentId?: string;
  failSoft?: boolean;
}

export interface SyncProductData {
  metadata?: Record<string, unknown> | null;
  id: string; //medusaProductId
  title: string;
  handle: string;
}

export interface AiProductDescriptionDraftData {
  medusa_product_id: string;
  product_title: string;
  product_handle: string;
  rich_description: string;
  features: string[];
  specifications: Record<string, unknown>;
  seo_title: string;
  seo_description: string;
  meta_keywords: string[];
}

export interface AiProductDocumentDraftData {
  medusa_product_id: string;
  product_title: string;
  product_handle: string;
  title: string;
  document_type: string;
  source_url: string;
  source_kind: string;
  source_label: string;
  source_checked_at: string;
  search_keywords: string[];
  is_public: boolean;
}

export interface SyncBrandData {
  id: string; //medusaBrandId
  name: string;
  handle: string;
}

export interface SyncCollectionData {
  id: string; // medusaCollectionId
  title: string;
  handle: string;
}

class StrapiModuleService {
  protected logger_: Logger;
  private config_: StrapiConfig;

  constructor({ logger }: InjectedDependencies, options: StrapiConfig) {
    this.logger_ = logger;

    this.config_ = options;

    if (!this.config_.apiToken) {
      this.logger_.warn(
        "STRAPI_API_TOKEN not configured. Strapi integration will be disabled."
      );
    }
  }

  private async makeRequest(
    endpoint: string,
    options: StrapiRequestOptions = {}
  ): Promise<any> {
    const { suppressErrorLog = false, useAuth = true, ...fetchOptions } = options;

    if (useAuth && !this.config_.apiToken) {
      throw new Error("Strapi API token not configured");
    }

    const url = `${this.config_.apiUrl}/api/${endpoint}`;

    const defaultHeaders: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (useAuth) {
      defaultHeaders.Authorization = `Bearer ${this.config_.apiToken}`;
    }

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        headers: {
          ...defaultHeaders,
          ...fetchOptions.headers,
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new StrapiHttpError(response.status, errorText);
      } else if (response.status === 204) {
        return Promise.resolve({}); // Resolve with an empty object for 204
      }

      return await response.json();
    } catch (error) {
      if (!suppressErrorLog) {
        const normalizedError =
          error instanceof Error ? error : new Error(String(error));
        this.logger_.error(
          `Strapi API request failed: ${endpoint}`,
          normalizedError
        );
      }
      throw error;
    }
  }

  //===============Product Description Section===============
  async createProductDescription(product: SyncProductData): Promise<any> {
    // AI import owns the first CMS write; the product.created event must not race it.
    if (product.metadata?.ai_product_draft_id) return null;
    try {
      // Check if product description already exists
      const existing = await this.findProductDescriptionForWrite(product.id);
      if (existing) {
        this.logger_.info(
          `Product description already exists for product: ${product.id}`
        );
        return existing;
      }

      const productDescriptionData = {
        data: {
          medusa_product_id: product.id,
          product_title: product.title,
          product_handle: product.handle,
          rich_description: "",
          features: [],
          specifications: {},
          seo_title: product.title,
          seo_description: "",
          meta_keywords: [],
          last_synced: new Date().toISOString(),
          sync_status: "synced",
        },
      };

      const result = await this.makeRequest("product-descriptions", {
        method: "POST",
        body: JSON.stringify(productDescriptionData),
      });

      this.logger_.info(
        `Created product description in Strapi for product: ${product.id}`
      );
      return result.data;
    } catch (error) {
      this.logger_.error(
        `Failed to create product description for ${product.id}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async updateProductDescription(product: SyncProductData): Promise<any> {
    try {
      const existing = await this.findProductDescription(product.id);
      if (!existing) {
        // If it doesn't exist, create it
        return await this.createProductDescription(product);
      }

      // Only update fields that are synced from Medusa
      const updateData = {
        data: {
          product_title: product.title,
          product_handle: product.handle,
          last_synced: new Date().toISOString(),
          sync_status: "synced",
        },
      };

      const result = await this.makeRequest(
        `product-descriptions/${existing.documentId}`,
        {
          method: "PUT",
          body: JSON.stringify(updateData),
        }
      );

      this.logger_.info(
        `Updated product description in Strapi for product: ${product.id}`
      );
      return result.data;
    } catch (error) {
      this.logger_.error(
        `Failed to update product description for ${product.id}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async deleteProductDescription(medusaProductId: string): Promise<void> {
    try {
      const existing = await this.findProductDescription(medusaProductId);
      if (!existing) {
        this.logger_.info(
          `No product description found to delete for product: ${medusaProductId}`
        );
        return;
      }

      await this.makeRequest(`product-descriptions/${existing.documentId}`, {
        method: "DELETE",
      });

      this.logger_.info(
        `Deleted product description from Strapi for product: ${medusaProductId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to delete product description for ${medusaProductId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async findProductDescription(medusaProductId: string): Promise<any> {
    try {
      const response = await this.makeRequest(
        `product-descriptions?filters[medusa_product_id][$eq]=${medusaProductId}`
      );
      return response.data.length > 0 ? response.data[0] : null;
    } catch (error) {
      this.logger_.error(
        `Failed to find product description for ${medusaProductId}`,
        new Error(error.message)
      );
      return null;
    }
  }

  async getProductDescription(medusaProductId: string): Promise<any> {
    try {
      const productDescription = await this.findProductDescription(
        medusaProductId
      );
      return productDescription;
    } catch (error) {
      this.logger_.error(
        `Failed to get product description for ${medusaProductId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async markProductDescriptionOutdated(medusaProductId: string): Promise<void> {
    try {
      const existing = await this.findProductDescription(medusaProductId);
      if (!existing) {
        this.logger_.info(
          `No product description found to mark as outdated for product: ${medusaProductId}`
        );
        return;
      }

      const updateData = {
        data: {
          sync_status: "outdated",
          last_synced: new Date().toISOString(),
        },
      };

      await this.makeRequest(`product-descriptions/${existing.documentId}`, {
        method: "PUT",
        body: JSON.stringify(updateData),
      });

      this.logger_.info(
        `Marked product description as outdated for product: ${medusaProductId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to mark product description as outdated for ${medusaProductId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  // A bundle may fill an empty description only. Never replace SEO, images,
  // specifications, other editorial work or a published version.
  async fillEmptyBundleDescription(productId: string, handle: string, text: string) {
    const documents = new Set<string>();
    let draftId = "";
    let alreadySaved = false;
    for (const status of ["draft", "published"]) {
      const response = await this.makeRequest(
        `product-descriptions?filters[medusa_product_id][$eq]=${encodeURIComponent(productId)}&status=${status}&pagination[pageSize]=2`
      );
      if (!Array.isArray(response.data) || response.data.length > 1) throw new Error("Ambiguous bundle description");
      const row = response.data[0];
      if (!row) continue;
      if (!row.documentId || row.product_handle !== handle || row.medusa_product_id !== productId)
        throw new Error("Bundle editorial identity changed");
      documents.add(row.documentId);
      if (status === "draft") {
        draftId = row.documentId;
        alreadySaved = row.rich_description === text;
      }
      if (row.rich_description && !(status === "draft" && alreadySaved))
        throw new Error("Existing bundle copy requires manual reconciliation");
    }
    if (!draftId || documents.size !== 1) throw new Error("Expected one existing CMS bundle draft");
    if (alreadySaved) return;
    return this.makeRequest(`product-descriptions/${encodeURIComponent(draftId)}?status=draft`, {
      method: "PUT",
      body: JSON.stringify({ data: { rich_description: text, sync_status: "manual" } }),
    });
  }

  async upsertAiProductDescriptionDraft(
    draft: AiProductDescriptionDraftData
  ): Promise<unknown> {
    const existing = await this.findProductDescriptionForWrite(draft.medusa_product_id);
    const documentId = existing?.documentId || existing?.id;
    const payload = {
      data: {
        medusa_product_id: draft.medusa_product_id,
        product_title: draft.product_title,
        product_handle: draft.product_handle,
        rich_description: draft.rich_description,
        features: draft.features,
        specifications: draft.specifications,
        seo_title: draft.seo_title,
        seo_description: draft.seo_description,
        meta_keywords: draft.meta_keywords,
        last_synced: new Date().toISOString(),
        sync_status: "manual",
      },
    };

    const result = (await this.makeRequest(
      documentId
        ? `product-descriptions/${documentId}?status=draft`
        : "product-descriptions?status=draft",
      {
        method: documentId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      }
    )) as { data: unknown };

    return result.data;
  }

  private async findProductDescriptionForWrite(productId: string): Promise<{ documentId?: string; id?: string } | null> {
    const records: { documentId?: string; id?: string }[] = [];
    for (const status of ["draft", "published"]) {
      const response = await this.makeRequest(`product-descriptions?filters[medusa_product_id][$eq]=${encodeURIComponent(productId)}&status=${status}&pagination[pageSize]=2`);
      if (!Array.isArray(response.data)) throw new Error("Invalid CMS description lookup response");
      records.push(...response.data);
    }
    const ids = new Set(records.map(record => record.documentId || record.id).filter(Boolean));
    if (ids.size > 1) throw new Error("Multiple CMS descriptions exist for this product. Reconcile their document identities before import.");
    if (records.length && !ids.size) throw new Error("CMS description has no document identity");
    return records[0] || null;
  }

  async getOutdatedProductDescriptions(): Promise<any[]> {
    try {
      const response = await this.makeRequest(
        `product-descriptions?filters[sync_status][$eq]=outdated`
      );

      return response.data;
    } catch (error) {
      this.logger_.error(
        `Failed to get outdated product descriptions`,
        new Error(error.message)
      );
      throw error;
    }
  }
  //====End======Product Description Section===============

  //===============Product Documents Section===============
  async getKnowledgeReference(
    documentId: string,
    productId: string,
    revision: string,
    options: { failSoft?: boolean } = {},
  ) {
    if (
      !knowledgeIdentifier(documentId) ||
      !knowledgeIdentifier(productId) ||
      !knowledgeDigest(revision)
    )
      return null;
    try {
      const response = await this.makeRequest(
        `product-documents/${encodeURIComponent(documentId)}/knowledge-reference?medusa_product_id=${encodeURIComponent(productId)}&revision=${revision}`,
        {
          useAuth: false,
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
          suppressErrorLog: true,
        },
      );
      const doc = verifiedReferenceDocument(response.data);
      const exact = doc?.document_id === documentId && doc.product_id === productId && doc.revision_hash === revision;
      if (!exact && options.failSoft === false)
        throw new Error("Invalid authoritative knowledge response; retry reconciliation.");
      return exact ? doc : null;
    } catch (error) {
      if (options.failSoft === false && !(error instanceof StrapiHttpError && error.status === 404))
        throw new Error("Authoritative knowledge source unavailable; retry reconciliation.");
      return null;
    }
  }
  async listProductDocuments(
    medusaProductId?: string,
    options: ListProductDocumentsOptions = {},
  ): Promise<KnowledgeProductDocument[]> {
    try {
      return await readPublicProductDocuments(
        (endpoint) =>
          this.makeRequest(endpoint, {
            suppressErrorLog: options.failSoft,
            useAuth: false,
            ...(options.includeKnowledge
              ? { cache: "no-store", signal: AbortSignal.timeout(5000) }
              : {}),
          }),
        medusaProductId,
        options,
      );
    } catch (error) {
      if (options.failSoft) {
        return [];
      }

      throw error;
    }
  }

  async getProductDocument(
    documentId: string,
  ): Promise<PublicProductDocument | null> {
    try {
      const encodedDocumentId = encodeURIComponent(documentId);
      const response = await this.makeRequest(
        `product-documents?populate[file]=true&filters[documentId][$eq]=${encodedDocumentId}&filters[is_public][$eq]=true&pagination[pageSize]=1`,
        { useAuth: false },
      );
      const document = normalizeStrapiProductDocument(response.data?.[0]);

      return document.id && (document.file_url || document.source_url)
        ? document
        : null;
    } catch (error) {
      this.logger_.error(
        `Failed to get product document for ${documentId}`,
        new Error(error.message),
      );
      return null;
    }
  }

  async upsertAiProductDocumentDrafts(
    medusaProductId: string,
    documents: AiProductDocumentDraftData[],
  ): Promise<unknown[]> {
    if (!knowledgeIdentifier(medusaProductId) || documents.some((document) => document.medusa_product_id !== medusaProductId))
      throw new Error("Document intake must target the exact native product.");
    const upserted: unknown[] = [];
    for (const document of documents) {
      const response = await this.makeRequest("product-documents/import-upsert", {
        method: "PUT",
        body: JSON.stringify({ data: document }),
      });
      const source = new URL(document.source_url); source.hash = "";
      const record = response?.data;
      if (!record || !knowledgeIdentifier(record.documentId) || record.medusa_product_id !== medusaProductId || record.source_url !== source.href)
        throw new Error("Invalid atomic document intake identity response.");
      upserted.push(record);
    }
    return upserted;
  }

  //====End======Product Documents Section===============

  //===============Brand Description Section===============

  async findBrandDescription(medusaBrandId: string): Promise<any> {
    try {
      const response = await this.makeRequest(
        `brand-descriptions?filters[medusa_brand_id][$eq]=${medusaBrandId}`
      );
      return response.data.length > 0 ? response.data[0] : null;
    } catch (error) {
      this.logger_.error(
        `Failed to find brand description for ${medusaBrandId}`,
        new Error(error.message)
      );
      return null;
    }
  }

  async createBrandDescription(brand: SyncBrandData): Promise<any> {
    try {
      // Check if brand description already exists
      const existing = await this.findBrandDescription(brand.id);
      if (existing) {
        this.logger_.info(
          `Brand description already exists for brand: ${brand.id}`
        );
        return existing;
      }

      const brandDescriptionData = {
        data: {
          medusa_brand_id: brand.id,
          brand_name: brand.name,
          brand_handle: brand.handle,
          rich_description: "",
          seo_title: brand.name,
          seo_description: "",
          meta_keywords: [],
          last_synced: new Date().toISOString(),
          sync_status: "synced",
        },
      };

      const result = await this.makeRequest("brand-descriptions", {
        method: "POST",
        body: JSON.stringify(brandDescriptionData),
      });

      this.logger_.info(
        `Created brand description in Strapi for brand: ${brand.id}`
      );
      return result.data;
    } catch (error) {
      this.logger_.error(
        `Failed to create brand description for ${brand.id}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async updateBrandDescription(brand: SyncBrandData): Promise<any> {
    try {
      const existing = await this.findBrandDescription(brand.id);
      if (!existing) {
        // If it doesn't exist, create it
        return await this.createBrandDescription(brand);
      }

      // Only update fields that are synced from Medusa
      const updateData = {
        data: {
          brand_name: brand.name,
          brand_handle: brand.handle,
          last_synced: new Date().toISOString(),
          sync_status: "synced",
        },
      };

      const result = await this.makeRequest(
        `brand-descriptions/${existing.documentId}`,
        {
          method: "PUT",
          body: JSON.stringify(updateData),
        }
      );

      this.logger_.info(
        `Updated brand description in Strapi for brand: ${brand.id}`
      );
      return result.data;
    } catch (error) {
      this.logger_.error(
        `Failed to update brand description for ${brand.id}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async deleteBrandDescription(medusaBrandId: string): Promise<void> {
    try {
      const existing = await this.findBrandDescription(medusaBrandId);
      if (!existing) {
        this.logger_.info(
          `No brand description found to delete for brand: ${medusaBrandId}`
        );
        return;
      }

      await this.makeRequest(`brand-descriptions/${existing.documentId}`, {
        method: "DELETE",
      });

      this.logger_.info(
        `Deleted brand description from Strapi for brand: ${medusaBrandId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to delete brand description for ${medusaBrandId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async getBrandDescription(medusaBrandId: string): Promise<any> {
    try {
      const brandDescription = await this.findBrandDescription(
        medusaBrandId
      );
      return brandDescription;
    } catch (error) {
      this.logger_.error(
        `Failed to get brand description for ${medusaBrandId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async markBrandDescriptionOutdated(medusaBrandId: string): Promise<void> {
    try {
      const existing = await this.findBrandDescription(medusaBrandId);
      if (!existing) {
        this.logger_.info(
          `No brand description found to mark as outdated for brand: ${medusaBrandId}`
        );
        return;
      }

      const updateData = {
        data: {
          sync_status: "outdated",
          last_synced: new Date().toISOString(),
        },
      };

      await this.makeRequest(`brand-descriptions/${existing.documentId}`, {
        method: "PUT",
        body: JSON.stringify(updateData),
      });

      this.logger_.info(
        `Marked brand description as outdated for brand: ${medusaBrandId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to mark brand description as outdated for ${medusaBrandId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async getOutdatedBrandDescriptions(): Promise<any[]> {
    try {
      const response = await this.makeRequest(
        `brand-descriptions?filters[sync_status][$eq]=outdated`
      );

      return response.data;
    } catch (error) {
      this.logger_.error(
        `Failed to get outdated brand descriptions`,
        new Error(error.message)
      );
      throw error;
    }
  }

  //====End======Brand Description Section===============

  //===============Collection Description Section===============

  private async findCollectionDescriptionByStatus(
    medusaCollectionId: string,
    status: "draft" | "published"
  ): Promise<any> {
    const response = await this.makeRequest(
      `collections?status=${status}&filters[medusa_collection_id][$eq]=${medusaCollectionId}`
    );

    return response.data.length > 0 ? response.data[0] : null;
  }

  async findCollectionDescription(medusaCollectionId: string): Promise<any> {
    try {
      const published = await this.findCollectionDescriptionByStatus(
        medusaCollectionId,
        "published"
      );

      if (published) {
        return published;
      }

      return await this.findCollectionDescriptionByStatus(
        medusaCollectionId,
        "draft"
      );
    } catch (error) {
      this.logger_.error(
        `Failed to find collection description for ${medusaCollectionId}`,
        new Error(error.message)
      );
      return null;
    }
  }

  async createCollectionDescription(collection: SyncCollectionData): Promise<any> {
    try {
      const existing = await this.findCollectionDescription(collection.id);
      if (existing) {
        this.logger_.info(
          `Collection description already exists for collection: ${collection.id}`
        );
        return existing;
      }

      const collectionDescriptionData = {
        data: {
          medusa_collection_id: collection.id,
          Title: collection.title,
          Handle: collection.handle,
          last_synced: new Date().toISOString(),
          sync_status: "synced",
        },
      };

      const result = await this.makeRequest("collections", {
        method: "POST",
        body: JSON.stringify(collectionDescriptionData),
      });

      this.logger_.info(
        `Created collection description in Strapi for collection: ${collection.id}`
      );
      return result.data;
    } catch (error) {
      this.logger_.error(
        `Failed to create collection description for ${collection.id}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async updateCollectionDescription(collection: SyncCollectionData): Promise<any> {
    try {
      const existing = await this.findCollectionDescription(collection.id);
      if (!existing) {
        return await this.createCollectionDescription(collection);
      }

      const updateData = {
        data: {
          medusa_collection_id: collection.id,
          Title: collection.title,
          Handle: collection.handle,
          last_synced: new Date().toISOString(),
          sync_status: "synced",
        },
      };

      const result = await this.makeRequest(`collections/${existing.documentId}`, {
        method: "PUT",
        body: JSON.stringify(updateData),
      });

      this.logger_.info(
        `Updated collection description in Strapi for collection: ${collection.id}`
      );
      return result.data;
    } catch (error) {
      this.logger_.error(
        `Failed to update collection description for ${collection.id}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async deleteCollectionDescription(medusaCollectionId: string): Promise<void> {
    try {
      const existing = await this.findCollectionDescription(medusaCollectionId);
      if (!existing) {
        this.logger_.info(
          `No collection description found to delete for collection: ${medusaCollectionId}`
        );
        return;
      }

      await this.makeRequest(`collections/${existing.documentId}`, {
        method: "DELETE",
      });

      this.logger_.info(
        `Deleted collection description from Strapi for collection: ${medusaCollectionId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to delete collection description for ${medusaCollectionId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async markCollectionDescriptionDeleted(medusaCollectionId: string): Promise<void> {
    try {
      const draft = await this.findCollectionDescriptionByStatus(
        medusaCollectionId,
        "draft"
      );
      const published = await this.findCollectionDescriptionByStatus(
        medusaCollectionId,
        "published"
      );
      const existing = draft ?? published;

      if (!existing) {
        this.logger_.info(
          `No collection description found to soft delete for collection: ${medusaCollectionId}`
        );
        return;
      }

      await this.makeRequest(`collections/${existing.documentId}/unpublish`, {
        method: "POST",
      });

      this.logger_.info(
        `Soft deleted and unpublished collection description in Strapi for collection: ${medusaCollectionId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to soft delete and unpublish collection description for ${medusaCollectionId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  async markCollectionDescriptionOutdated(medusaCollectionId: string): Promise<void> {
    try {
      const existing = await this.findCollectionDescription(medusaCollectionId);
      if (!existing) {
        this.logger_.info(
          `No collection description found to mark as outdated for collection: ${medusaCollectionId}`
        );
        return;
      }

      const updateData = {
        data: {
          sync_status: "outdated",
          last_synced: new Date().toISOString(),
        },
      };

      await this.makeRequest(`collections/${existing.documentId}`, {
        method: "PUT",
        body: JSON.stringify(updateData),
      });

      this.logger_.info(
        `Marked collection description as outdated for collection: ${medusaCollectionId}`
      );
    } catch (error) {
      this.logger_.error(
        `Failed to mark collection description as outdated for ${medusaCollectionId}`,
        new Error(error.message)
      );
      throw error;
    }
  }

  //====End======Collection Description Section===============

}

export default StrapiModuleService;
