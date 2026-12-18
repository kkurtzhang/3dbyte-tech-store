import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";

import { renderOrderPlacedEmail } from "../../emails/renderers/order-placed";
import type { OrderPlacedEmailOrder } from "../../emails/types";
import {
  extractPaymentMethodId,
  retrieveStripePaymentMethod,
  type OrderWithPayments,
} from "../../utils/stripe-payment-method";
import { resolveSenderProfileFromContainer } from "../../lib/email-settings/sender-profiles";

type OrderPlacedEvent = {
  id: string;
};

const orderFields = [
  "id",
  "email",
  "display_id",
  "custom_display_id",
  "created_at",
  "currency_code",
  "payment_status",
  "subtotal",
  "item_subtotal",
  "item_total",
  "raw_subtotal",
  "raw_item_subtotal",
  "raw_item_total",
  "shipping_subtotal",
  "raw_shipping_subtotal",
  "shipping_total",
  "raw_shipping_total",
  "discount_total",
  "tax_total",
  "raw_tax_total",
  "total",
  "raw_total",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.data",
  "items.id",
  "items.title",
  "items.subtitle",
  "items.product_title",
  "items.variant_title",
  "items.variant_sku",
  "items.quantity",
  "items.detail.quantity",
  "items.detail.raw_quantity",
  "items.unit_price",
  "items.subtotal",
  "items.total",
  "items.item_subtotal",
  "items.item_total",
  "items.raw_subtotal",
  "items.raw_total",
  "items.raw_item_subtotal",
  "items.raw_item_total",
  "items.raw_quantity",
  "items.metadata",
  "items.thumbnail",
  "items.variant.preorder_variant.status",
  "items.variant.preorder_variant.available_date",
  "shipping_address.first_name",
  "shipping_address.last_name",
  "shipping_address.company",
  "shipping_address.address_1",
  "shipping_address.address_2",
  "shipping_address.city",
  "shipping_address.province",
  "shipping_address.postal_code",
  "shipping_address.country_code",
  "shipping_address.phone",
  "billing_address.first_name",
  "billing_address.last_name",
  "billing_address.company",
  "billing_address.address_1",
  "billing_address.address_2",
  "billing_address.city",
  "billing_address.province",
  "billing_address.postal_code",
  "billing_address.country_code",
  "billing_address.phone",
  "shipping_methods.name",
  "shipping_methods.amount",
];

const promotionDisplayFields = [
  "credit_line_total",
  "original_item_total",
  "original_shipping_total",
  "items.adjustments.code",
  "items.adjustments.amount",
  "items.adjustments.is_tax_inclusive",
  "items.tax_lines.rate",
];

const isTruthyEnvValue = (value: string | undefined): boolean =>
  value?.toLowerCase() === "true";

const isDevelopmentEnv = (
  env: Partial<Record<string, string | undefined>>,
): boolean => (env.NODE_ENV || "development") === "development";

const isMaildevEmailProviderConfigured = (
  env: Partial<Record<string, string | undefined>>,
): boolean => {
  if (env.MAILDEV_ENABLED !== undefined) {
    return isTruthyEnvValue(env.MAILDEV_ENABLED);
  }

  return isDevelopmentEnv(env);
};

const isResendEmailProviderConfigured = (
  env: Partial<Record<string, string | undefined>>,
): boolean =>
  Boolean(env.RESEND_API_KEY?.trim() && env.RESEND_FROM_EMAIL?.trim());

const isCompatibleEmailProviderConfigured = (
  env: Partial<Record<string, string | undefined>>,
): boolean =>
  isMaildevEmailProviderConfigured(env) || isResendEmailProviderConfigured(env);

const isOrderEmailFlagEnabled = (
  env: Partial<Record<string, string | undefined>>,
): boolean => {
  if (env.ORDER_EMAILS_ENABLED !== undefined) {
    return isTruthyEnvValue(env.ORDER_EMAILS_ENABLED);
  }

  return isDevelopmentEnv(env);
};

export const areOrderEmailsEnabled = (
  env: Partial<Record<string, string | undefined>> = process.env,
): boolean => {
  return (
    isOrderEmailFlagEnabled(env) && isCompatibleEmailProviderConfigured(env)
  );
};

const getTrackingPaymentMethod = async (order: OrderWithPayments) => {
  const paymentMethodId = extractPaymentMethodId(order);

  if (!paymentMethodId) {
    return null;
  }

  try {
    return await retrieveStripePaymentMethod(paymentMethodId);
  } catch {
    return null;
  }
};

export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<OrderPlacedEvent>) {
  if (!areOrderEmailsEnabled()) {
    return;
  }

  const query = container.resolve("query");

  const {
    data: [store],
  } = await query.graph({
    entity: "store",
    fields: ["name"],
  });

  const retrieveOrder = (fields: string[]) => query.graph({
    entity: "order",
    fields,
    filters: { id: data.id },
  });
  const { data: [order] } = await retrieveOrder([
    ...orderFields,
    ...promotionDisplayFields,
  ]).catch(() => {
    // Prefer a generic discount receipt to losing confirmation if an older
    // order graph cannot project adjustment metadata.
    return retrieveOrder(orderFields);
  });

  if (!order?.email) {
    return;
  }

  const notificationModule = container.resolve("notification");
  const senderProfile = await resolveSenderProfileFromContainer(
    container,
    "order",
  );
  const trackingPaymentMethod = await getTrackingPaymentMethod(
    order as OrderWithPayments,
  );
  const content = await renderOrderPlacedEmail({
    order: {
      ...(order as unknown as OrderPlacedEmailOrder),
      ...(trackingPaymentMethod
        ? { tracking_payment_method: trackingPaymentMethod }
        : {}),
    },
    store: {
      name: store?.name,
    },
  });

  await notificationModule.createNotifications({
    to: order.email,
    channel: "email",
    template: "order-placed",
    from: senderProfile.from,
    provider_data: {
      reply_to: senderProfile.reply_to,
    },
    idempotency_key: `order-placed/${order.id}`,
    content,
    data: {
      order,
      email_metadata: {
        entity_id: order.id,
        event: "order.placed",
        idempotency_key: `order-placed/${order.id}`,
      },
    },
  });
}

export const config: SubscriberConfig = {
  event: "order.placed",
};
