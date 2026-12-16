import { ModuleProvider, Modules } from "@medusajs/framework/utils";
import PreviewMailNotificationService from "./service";

export default ModuleProvider(Modules.NOTIFICATION, {
  services: [PreviewMailNotificationService],
});
