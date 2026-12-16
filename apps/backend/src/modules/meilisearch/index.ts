import { Module } from "@medusajs/framework/utils";
import MeilisearchModuleService from "./service";
import { isCommercePreviewHealthOnly } from "../../lib/medusa-runtime-config";
import configureCategoryIndexLoader from "./loaders/configure-category-index";
import configureBrandIndexLoader from "./loaders/configure-brand-index";
import configureProductIndexLoader from "./loaders/configure-product-index";
import configureAddressIndexLoader from "./loaders/configure-address-index";
import configureLocalityIndexLoader from "./loaders/configure-locality-index";

export const MEILISEARCH_MODULE = "meilisearch";

export default Module(MEILISEARCH_MODULE, {
  service: MeilisearchModuleService,
  // The private health fixture probes Meili health only, not index writes.
  loaders: isCommercePreviewHealthOnly() ? [] : [
    configureCategoryIndexLoader,
    configureBrandIndexLoader,
    configureProductIndexLoader,
    configureAddressIndexLoader,
    configureLocalityIndexLoader,
  ],
});
