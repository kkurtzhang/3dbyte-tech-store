import type {
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types";
import { AbstractNotificationProviderService } from "@medusajs/framework/utils";

/** Acknowledge preview workflows without a client, external delivery or payload logging. */
export default class PreviewMailNotificationService extends AbstractNotificationProviderService {
  static identifier = "preview-mail";

  async send(
    _notification: ProviderSendNotificationDTO,
  ): Promise<ProviderSendNotificationResultsDTO> {
    return {};
  }
}
