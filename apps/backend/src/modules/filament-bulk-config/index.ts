import { Module } from "@medusajs/framework/utils"
import FilamentBulkConfigModuleService from "./service"

export default Module("filamentBulkConfig", { service: FilamentBulkConfigModuleService })
