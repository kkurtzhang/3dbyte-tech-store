import { renderOrderPlacedEmail } from "../renderers/order-placed";

const order = {
  created_at: "2026-05-05T08:00:00.000Z",
  currency_code: "aud",
  discount_total: 0,
  display_id: 1001,
  email: "test@demo.com",
  id: "order_123",
  item_total: 250.49,
  payment_status: "authorized",
  payment_collections: [
    {
      id: "pay_col_1",
      payments: [
        {
          id: "pay_1",
          provider_id: "stripe",
          data: {
            payment_intent: "pi_should_not_render",
            payment_method_details: {
              card: {
                brand: "visa",
                last4: "4242",
              },
            },
          },
        },
      ],
    },
  ],
  items: [
    {
      id: "item_123",
      product_title: "Polymaker HT-PLA-GF",
      quantity: 1,
      total: 250.49,
      variant_title: "Black",
    },
  ],
  billing_address: {
    first_name: "Grace",
    last_name: "Hopper",
    address_1: "9 Invoice Road",
    city: "Sydney",
    province: "NSW",
    postal_code: "2000",
    country_code: "au",
  },
  shipping_address: {
    first_name: "Ada",
    last_name: "Lovelace",
    address_1: "1 Test Street",
    city: "Hobart",
    province: "TAS",
    postal_code: "7000",
    country_code: "au",
  },
  shipping_methods: [
    {
      name: "Australia Post Standard",
    },
  ],
  shipping_total: 12,
  subtotal: 250.49,
  tax_total: 0,
  total: 262.49,
};

describe("renderOrderPlacedEmail", () => {
  it("shows the applied bulk discount and exact totals in HTML and plain text", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        items: [{
          ...order.items[0],
          discount_total: 18.475,
          adjustments: [{ code: "FILAMENT-MIX-5", amount: 18.475, is_tax_inclusive: true }],
        }],
        discount_total: 18.475,
        original_item_total: 184.75,
        original_shipping_total: 13.88,
        shipping_total: 13.88,
        subtotal: 180.155,
        total: 180.155,
      },
      store: { name: "3D Byte Tech Store" },
    });

    expect(rendered.text).toContain("5-roll bulk discount: -A$18.47");
    expect(rendered.text).toContain("Subtotal: A$184.75");
    expect(rendered.text).toContain("Total (AUD): A$180.16");
    expect(rendered.html).toContain("5-roll bulk discount");
    expect(rendered.html).toContain("-A$18.47");
  });

  it("keeps the order confirmation clear, reassuring, and actionable", async () => {
    process.env.EMAIL_ASSET_BASE_URL = "https://store.3dbytetech.com.au";

    const rendered = await renderOrderPlacedEmail({
      order,
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.subject).toBe("Your 3D Byte Tech order #1001 is confirmed");
    expect(rendered.html).toContain("Thanks, we have received your order.");
    expect(rendered.html).toContain("Track your order");
    expect(rendered.html).toContain("Order Summary");
    expect(rendered.html).toContain("Need help with this order?");
    expect(rendered.html).toContain(
      "https://store.3dbytetech.com.au/brand/logos/logo-primary-horizontal-640w.png",
    );
    expect(rendered.html).toContain('alt="3D Byte Tech"');
    expect(rendered.text).toContain("Track your order:");
    expect(rendered.text).toContain("Shipping method: Australia Post Standard");
    expect(rendered.text).toContain("Payment method: Visa ending in 4242");
  });

  it("renders provider-neutral subject, html, and text", async () => {
    const rendered = await renderOrderPlacedEmail({
      order,
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.subject).toBe("Your 3D Byte Tech order #1001 is confirmed");
    expect(rendered.html).toContain("Polymaker HT-PLA-GF");
    expect(rendered.html).toContain("A$250.49");
    expect(rendered.html).not.toContain("A$NaN");
    expect(rendered.html).toContain("Hobart TAS 7000");
    expect(rendered.html).toContain("Sydney NSW 2000");
    expect(rendered.html).toContain("Australia Post Standard");
    expect(rendered.html).toContain("Payment method:");
    expect(rendered.html).toContain("Visa ending in 4242");
    expect(rendered.html).not.toContain("pi_should_not_render");
    expect(rendered.text).toContain("Order #1001");
    expect(rendered.text).toContain("Payment method: Visa ending in 4242");
    expect(rendered.text).not.toContain("pi_should_not_render");
    expect(rendered.text).toContain("Total (AUD): A$262.49");
  });

  it("renders discounted order totals from pre-discount subtotal through final total", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        discount_total: 20,
        item_total: 230.49,
        subtotal: 250.49,
        total: 242.49,
      },
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.html).toContain("Subtotal");
    expect(rendered.html).toContain("A$250.49");
    expect(rendered.html).toContain("Discount");
    expect(rendered.html).toContain("-A$20.00");
    expect(rendered.text).toContain("Subtotal: A$250.49");
    expect(rendered.text).toContain("Discount: -A$20.00");
    expect(rendered.text).toContain("Shipping: A$12.00");
    expect(rendered.text).toContain("Total (AUD): A$242.49");
    expect(rendered.text).toContain("(Includes GST: A$0.00)");
    expect(rendered.text).not.toContain("Subtotal incl. GST");
    expect(rendered.text).not.toContain("Shipping incl. GST");
  });

  it("uses customer-facing display id and falls back to line totals when unit price is absent", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        custom_display_id: "3DB-1777978800123",
        display_id: 5,
        id: "order_01KQP_TEST",
        items: [
          {
            id: "item_without_unit_price",
            product_title: "LDO Colony Clacker Door Kit",
            quantity: 2,
            total: 40,
            variant_title: "Black",
          },
        ],
      },
      store: { name: "Medusa Store" },
    });

    expect(rendered.subject).toBe(
      "Your 3D Byte Tech order 3DB-1777978800123 is confirmed",
    );
    expect(rendered.text).toContain("Order 3DB-1777978800123");
    expect(rendered.html).toContain("A$40.00");
    expect(rendered.html).not.toContain("order_01KQP_TEST");
    expect(rendered.html).not.toContain("A$NaN");
  });

  it("renders Medusa raw amount and detail quantity fields from order query payloads", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        custom_display_id: "3DB-1777976810295",
        item_subtotal: undefined,
        item_total: undefined,
        shipping_subtotal: undefined,
        shipping_total: undefined,
        subtotal: undefined,
        tax_total: undefined,
        total: undefined,
        raw_item_subtotal: { value: "19" },
        raw_shipping_subtotal: { value: "11.87" },
        raw_tax_total: { value: "3.09" },
        raw_total: { value: "33.96" },
        items: [
          {
            id: "item_raw_payload",
            product_title:
              "Polymaker™ High Temp HT-PLA-GF 1kg 1.75mm Filament",
            quantity: undefined,
            detail: {
              quantity: 1,
            },
            raw_total: { value: "19" },
            variant_sku: "3DB-POL-PA18008",
            variant_title: "Power Tool Green",
          },
        ],
      },
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.text).toContain(
      "1 x Polymaker™ High Temp HT-PLA-GF 1kg 1.75mm Filament",
    );
    expect(rendered.html).toContain("A$19.00");
    expect(rendered.text).toContain("Subtotal: A$22.09");
    expect(rendered.html).toContain("Shipping");
    expect(rendered.html).toContain("A$11.87");
    expect(rendered.html).toContain("A$3.09");
    expect(rendered.html).toContain("A$33.96");
    expect(rendered.html).not.toContain("Qty </");
    expect(rendered.text).toContain(
      "1 x Polymaker™ High Temp HT-PLA-GF 1kg 1.75mm Filament (Power Tool Green) - A$19.00",
    );
    expect(rendered.text).toContain("Total (AUD): A$33.96");
  });

  it("hides Medusa default variant labels from customer-facing email item text", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        items: [
          {
            id: "item_default_variant",
            product_title: "Polymaker PLA Pro 1.75mm 1kg",
            quantity: 1,
            subtotal: 29,
            unit_price: 29,
            variant_title: "Default Variant",
          },
          {
            id: "item_real_variant",
            product_title: "Polymaker PETG 1.75mm 1kg",
            quantity: 1,
            subtotal: 31,
            unit_price: 31,
            variant_title: "Black",
          },
        ],
      },
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.text).toContain(
      "1 x Polymaker PLA Pro 1.75mm 1kg - A$29.00",
    );
    expect(rendered.text).toContain(
      "1 x Polymaker PETG 1.75mm 1kg (Black) - A$31.00",
    );
    expect(rendered.text).not.toContain("(Default Variant)");
    expect(rendered.html).not.toContain("Default Variant");
  });

  it("renders Medusa BigNumber-like totals with compact quantity and price text", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        custom_display_id: "3DB-1777976810295",
        item_subtotal: { numeric: 19, valueOf: () => 19 },
        shipping_subtotal: { numeric: 10.79, valueOf: () => 10.79 },
        shipping_total: { numeric: 11.87, valueOf: () => 11.87 },
        tax_total: { numeric: 3.09, valueOf: () => 3.09 },
        total: { numeric: 33.96, valueOf: () => 33.96 },
        items: [
          {
            id: "item_bignumber_payload",
            product_title: "Polymaker HT-PLA-GF",
            quantity: { numeric: 1, valueOf: () => 1 },
            subtotal: { numeric: 19, valueOf: () => 19 },
            unit_price: { numeric: 19, valueOf: () => 19 },
            variant_title: "Power Tool Green",
          },
        ],
      },
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.text).toContain(
      "1 x Polymaker HT-PLA-GF (Power Tool Green) - A$19.00",
    );
    expect(rendered.text).not.toContain("Unit:");
    expect(rendered.html).toContain("Qty");
    expect(rendered.html).not.toContain("Unit");
    expect(rendered.text).toContain("Subtotal: A$22.09");
    expect(rendered.text).toContain("Shipping: A$11.87");
    expect(rendered.text).not.toContain("Shipping: A$10.79");
    expect(rendered.text).toContain("Total (AUD): A$33.96");
    expect(rendered.text).toContain("(Includes GST: A$3.09)");
  });

  it("renders graph tax-inclusive order totals without adding GST again", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        subtotal: 383.39,
        item_subtotal: 356.89,
        item_total: 392.579,
        shipping_subtotal: 26.5,
        shipping_total: 29.15,
        tax_total: 38.339,
        total: 421.729,
        items: [
          {
            id: "item_graph_1",
            product_title: "LDO Colony Clacker Door Kit",
            quantity: 3,
            subtotal: 144.09,
            total: 158.499,
            unit_price: 48.03,
            variant_title: "Hardware Kit + Panel / Black - 180",
          },
        ],
      },
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.text).toContain(
      "3 x LDO Colony Clacker Door Kit (Hardware Kit + Panel / Black - 180) - A$144.09",
    );
    expect(rendered.text).toContain("Subtotal: A$356.89");
    expect(rendered.text).toContain("Shipping: A$26.50");
    expect(rendered.text).toContain("Total (AUD): A$383.39");
    expect(rendered.text).toContain("(Includes GST: A$34.85)");
    expect(rendered.text).not.toContain("Subtotal: A$392.58");
    expect(rendered.text).not.toContain("Shipping: A$29.15");
    expect(rendered.text).not.toContain("Total (AUD): A$421.73");
  });

  it("labels preorder release dates, groups bundled items, and links to order tracking", async () => {
    const rendered = await renderOrderPlacedEmail({
      order: {
        ...order,
        custom_display_id: "3DB-1777976810999",
        items: [
          {
            id: "bundle_child_1",
            metadata: {
              bundle_id: "bundle_1",
              bundle_title: "Printer Starter Bundle",
              bundle_quantity: 1,
            },
            product_title: "Nozzle Kit",
            quantity: 1,
            subtotal: 35,
            unit_price: 35,
            variant_sku: "NOZZLE-04",
            variant_title: "0.4mm",
          },
          {
            id: "preorder_item",
            product_title: "Polymaker HT-PLA-GF",
            quantity: 1,
            subtotal: 19,
            unit_price: 19,
            variant: {
              preorder_variant: {
                available_date: "2026-05-09T00:00:00.000Z",
                status: "enabled",
              },
            },
            variant_title: "Power Tool Green",
          },
          {
            id: "bundle_child_2",
            metadata: {
              bundle_id: "bundle_1",
              bundle_title: "Printer Starter Bundle",
              bundle_quantity: 1,
            },
            product_title: "Build Plate",
            quantity: 1,
            subtotal: 45,
            unit_price: 45,
          },
        ],
      },
      store: { name: "3D Byte Tech" },
    });

    expect(rendered.html).toContain("Printer Starter Bundle");
    expect(rendered.text).toContain("Bundle: Printer Starter Bundle - A$80.00");
    expect(rendered.text).toContain("Qty: 1");
    expect(rendered.text).toContain("Includes:");
    expect(rendered.text).toContain("  - 1 x Nozzle Kit - 0.4mm");
    expect(rendered.text).toContain("  - 1 x Build Plate");
    expect(rendered.text).toContain("Pre-order: releases 9 May 2026");
    expect(rendered.text).not.toContain("Bundle quantity");
    expect(rendered.text).not.toContain("Unit:");
    expect(rendered.text).not.toContain("SKU:");
    expect(rendered.html).toContain("Includes");
    expect(rendered.html).toContain("Nozzle Kit - 0.4mm");
    expect(rendered.html).not.toContain("NOZZLE-04");
    expect(rendered.html).toContain(
      "https://store.3dbytetech.com.au/track-order?reference=3DB-1777976810999",
    );
    expect(rendered.text).toContain(
      "Track your order: https://store.3dbytetech.com.au/track-order?reference=3DB-1777976810999",
    );
  });

  it("renders different configurations of one bundle as separate receipt groups", async () => {
    const configuration = (colour: string, quantity: number) =>
      ["Cleaning Cloth", `${colour} Spool`].map((product_title, index) => ({
        id: `${colour}-${index}`,
        product_title,
        quantity,
        subtotal: quantity * 20,
        unit_price: 20,
        metadata: {
          bundle_id: "bundle_1",
          bundle_key: `bundle_1:cloth:microfibre|spool:${colour}`,
          bundle_title: "Printer Starter Bundle",
          bundle_quantity: quantity,
        },
      }));
    const rendered = await renderOrderPlacedEmail({
      order: { ...order, items: [...configuration("Blue", 1), ...configuration("White", 2)] },
      store: { name: "3D Byte Tech" },
    });
    const groups = rendered.text.split("Bundle: Printer Starter Bundle");
    expect(groups).toHaveLength(3);
    expect(groups[1]).toContain("Qty: 1");
    expect(groups[1]).toContain("1 x Blue Spool");
    expect(groups[1]).not.toContain("White Spool");
    expect(groups[2]).toContain("Qty: 2");
    expect(groups[2]).toContain("2 x White Spool");
    expect(groups[2]).not.toContain("Blue Spool");
    expect(rendered.html.match(/Printer Starter Bundle/g)).toHaveLength(2);
  });

});
