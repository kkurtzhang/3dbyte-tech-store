import { model } from "@medusajs/framework/utils"

// Private, independent of storefront metadata and not linked to the Store graph.
export const FilamentBulkSelection = model.define("filament_bulk_selection", {
  id: model.id().primaryKey(),
  revision: model.number(),
  catalog: model.json(),
  updated_by: model.text(),
})
