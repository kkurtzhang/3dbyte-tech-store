import { Module } from "@medusajs/framework/utils";
import MeilisearchModuleService from "./service";
import { isCommercePreview, isCommercePreviewHealthOnly } from "../../lib/medusa-runtime-config";
import configureCategoryIndexLoader from "./loaders/configure-category-index";
import configureBrandIndexLoader from "./loaders/configure-brand-index";
import configureProductIndexLoader from "./loaders/configure-product-index";
import configureAddressIndexLoader from "./loaders/configure-address-index";
import configureLocalityIndexLoader from "./loaders/configure-locality-index";

export const MEILISEARCH_MODULE = "meilisearch";

export default Module(MEILISEARCH_MODULE, {
  service: MeilisearchModuleService,
  // The private catalogue is pre-seeded; payment QA must not change search settings.
  loaders: isCommercePreviewHealthOnly() || (isCommercePreview() &&
    process.env.COMMERCE_PREVIEW_STRIPE_SANDBOX === "true") ? [] : [
    configureCategoryIndexLoader,
    configureBrandIndexLoader,
    configureProductIndexLoader,
    configureAddressIndexLoader,
    configureLocalityIndexLoader,
  ],
});
