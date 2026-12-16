import type { Logger } from "@medusajs/framework/types";

import KarrioFulfillmentService from "../service";

const logger = {
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
} as unknown as Logger;

const defaultOptions = {
  apiUrl: "http://localhost:5002",
  apiKey: "test_key_123",
  testMode: true,
};

function getClient(service: KarrioFulfillmentService) {
  return service as unknown as {
    client: {
      getCarriers: jest.Mock;
      fetchRates: jest.Mock;
      createShipment: jest.Mock;
    };
  };
}

describe("KarrioFulfillmentService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("returns configured carrier-service fulfillment options when carriers are unavailable", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);
    getClient(service).client.getCarriers = jest
      .fn()
      .mockRejectedValue(new Error("offline"));

    const options = await service.getFulfillmentOptions();

    expect(options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Australia Post Standard",
          carrier_id: "australiapost",
          service: "australiapost_parcel_post",
        }),
        expect.objectContaining({
          name: "Aramex Priority",
          carrier_id: "aramex",
          service: "aramex_priority",
        }),
      ]),
    );
  });

  it("filters configured options to active Karrio carriers", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);
    getClient(service).client.getCarriers = jest.fn().mockResolvedValue([
      {
        carrier_id: "australiapost",
        carrier_name: "Australia Post",
        display_name: "Australia Post",
        active: true,
      },
      {
        carrier_id: "aramex",
        carrier_name: "Aramex",
        display_name: "Aramex",
        active: false,
      },
    ]);

    const options = await service.getFulfillmentOptions();

    expect(options.map((option) => option.id)).toEqual([
      "australiapost-parcel-post",
      "australiapost-express-post",
    ]);
  });

  it("rate-shops all active Karrio connections instead of sending stale option filters", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);
    const fetchRates = jest.fn().mockResolvedValue({
      rates: [
        {
          id: "rate_priority",
          carrier_id: "Aramex",
          carrier_name: "aramex_aunz",
          service: "aramex_aunz_priority",
          total_charge: 19.1,
          currency: "AUD",
          meta: {
            carrier_connection_id: "car_live_aramex",
            service_name: "PRIORITY",
          },
        },
      ],
    });
    getClient(service).client.fetchRates = fetchRates;

    const result = await service.calculatePrice(
      {
        carrier_id: "aramex",
        service: "aramex_priority",
        service_name: "Aramex Priority",
      },
      {},
      {
        shipping_address: {
          first_name: "Ada",
          last_name: "Lovelace",
          address_1: "1 Test Street",
          city: "Hobart",
          postal_code: "7000",
          country_code: "AU",
        },
        items: [{ quantity: 1, variant: { weight: 1, height: 12, width: 13, length: 14 } }],
      } as never,
    );

    expect(fetchRates).toHaveBeenCalledWith(
      expect.objectContaining({
        payment: { paid_by: "sender" },
      }),
    );
    expect(fetchRates.mock.calls[0][0]).not.toHaveProperty("carrier_ids");
    expect(fetchRates.mock.calls[0][0]).not.toHaveProperty("services");
    expect(result).toMatchObject({
      calculated_amount: 19.1,
      is_calculated_price_tax_inclusive: true,
    });
  });

  it("does not silently convert Karrio calculation failures into free shipping", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);

    getClient(service).client.fetchRates = jest
      .fn()
      .mockRejectedValue(new Error("Karrio unavailable"));

    await expect(
      service.calculatePrice(
        {},
        {},
        {
          shipping_address: {
            address_1: "40 crown st",
            city: "Wollongong",
            country_code: "au",
            postal_code: "2500",
            province: "nsw",
          },
          items: [{ variant: { weight: 1, height: 12, width: 13, length: 14 }, quantity: 1 }],
        } as never,
      ),
    ).rejects.toThrow("Karrio unavailable");
  });

  it("selects the requested Karrio service instead of always using the cheapest rate", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);

    getClient(service).client.fetchRates = jest.fn().mockResolvedValue({
      rates: [
        {
          id: "rat_economy",
          carrier_id: "aramex-au",
          carrier_name: "aramex_aunz",
          service: "aramex_aunz_economy",
          total_charge: 11.19,
          currency: "AUD",
          transit_days: 6,
          meta: { service_code: "E", service_name: "ECONOMY" },
          test_mode: false,
        },
        {
          id: "rat_priority",
          carrier_id: "aramex-au",
          carrier_name: "aramex_aunz",
          service: "aramex_aunz_priority",
          total_charge: 17.79,
          currency: "AUD",
          transit_days: 5,
          meta: { service_code: "P", service_name: "PRIORITY" },
          test_mode: false,
        },
      ],
    });

    await expect(
      service.calculatePrice(
        { carrier_id: "aramex-au", service_code: "P", name: "Karrio-Express" },
        {},
        {
          shipping_address: {
            address_1: "40 crown st",
            city: "Wollongong",
            country_code: "au",
            postal_code: "2500",
            province: "nsw",
          },
          items: [{ variant: { weight: 0.5, height: 12, width: 13, length: 14 }, quantity: 1 }],
        } as never,
      ),
    ).resolves.toMatchObject({ calculated_amount: 17.79 });
  });

  it("prioritizes the selected live rate id saved on the cart shipping method", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);

    getClient(service).client.fetchRates = jest.fn().mockResolvedValue({
      rates: [
        {
          id: "rat_economy",
          carrier_id: "aramex-au",
          carrier_name: "aramex_aunz",
          service: "aramex_aunz_economy",
          total_charge: 11.19,
          currency: "AUD",
          transit_days: 6,
          meta: { service_code: "E", service_name: "ECONOMY" },
          test_mode: false,
        },
        {
          id: "rat_priority",
          carrier_id: "aramex-au",
          carrier_name: "aramex_aunz",
          service: "aramex_aunz_priority",
          total_charge: 17.79,
          currency: "AUD",
          transit_days: 5,
          meta: { service_code: "P", service_name: "PRIORITY" },
          test_mode: false,
        },
      ],
    });

    await expect(
      service.calculatePrice(
        { carrier_id: "aramex-au", service_code: "E", name: "Karrio-Standard" },
        { selected_rate_id: "rat_priority" },
        {
          shipping_address: {
            address_1: "40 crown st",
            city: "Wollongong",
            country_code: "au",
            postal_code: "2500",
            province: "nsw",
          },
          items: [{ variant: { weight: 0.5, height: 12, width: 13, length: 14 }, quantity: 1 }],
        } as never,
      ),
    ).resolves.toMatchObject({ calculated_amount: 17.79 });
  });

  it("uses selected live carrier data when the admin shipping option was recreated with stale data", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);
    const fetchRates = jest.fn().mockResolvedValue({
      rates: [
        {
          id: "rat_priority",
          carrier_id: "aramex-au",
          carrier_name: "aramex_aunz",
          service: "aramex_aunz_priority",
          total_charge: 17.79,
          currency: "AUD",
          transit_days: 5,
          meta: { service_name: "PRIORITY" },
          test_mode: false,
        },
      ],
    });
    getClient(service).client.fetchRates = fetchRates;

    await expect(
      service.calculatePrice(
        {
          carrier_id: "old-aramex-connection",
          service: "old_aramex_standard",
          name: "Aramex Priority",
        },
        {
          carrier_id: "aramex-au",
          service: "aramex_aunz_priority",
          selected_rate_id: "rat_priority",
          service_name: "Aramex Priority",
        },
        {
          shipping_address: {
            address_1: "40 crown st",
            city: "Wollongong",
            country_code: "au",
            postal_code: "2500",
            province: "nsw",
          },
          items: [{ variant: { weight: 0.5, height: 12, width: 13, length: 14 }, quantity: 1 }],
        } as never,
      ),
    ).resolves.toMatchObject({ calculated_amount: 17.79 });

    expect(fetchRates).toHaveBeenCalledWith(
      expect.objectContaining({
        payment: { paid_by: "sender" },
      }),
    );
    expect(fetchRates.mock.calls[0][0]).not.toHaveProperty("carrier_ids");
    expect(fetchRates.mock.calls[0][0]).not.toHaveProperty("services");
  });

  it("stores selected-rate metadata when creating a Karrio fulfillment label", async () => {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);
    const selectedRate = {
      id: "rat_live_aramex_priority",
      carrier_id: "Aramex",
      carrier_name: "aramex_aunz",
      service: "aramex_aunz",
      total_charge: 19.1,
      currency: "AUD",
    };
    const createShipment = jest.fn().mockResolvedValue({
      id: "shp_live_aramex_priority",
      status: "purchased",
      tracking_number: "ARX123456789",
      tracking_url: "https://track.test/ARX123456789",
      label_url: "https://karrio.test/labels/shp_live_aramex_priority.pdf",
      carrier_name: "aramex_aunz",
      carrier_id: "Aramex",
      service: "aramex_aunz",
      selected_rate: selectedRate,
      created_at: "2026-06-04T00:00:00Z",
    });
    getClient(service).client.createShipment = createShipment;

    const items = [
      { line_item_id: "qa-bundle", inventory_item_id: "component-1", quantity: 2 },
      { line_item_id: "qa-bundle", inventory_item_id: "component-2", quantity: 1 },
    ];
    const result = await service.createFulfillment(
      {
        selected_rate_id: "rat_live_aramex_priority",
        service: "stale_aramex_economy",
        carrier_id: "stale-aramex",
        service_name: "Aramex Priority",
      },
      items,
      {
        items: [{ id: "qa-bundle", quantity: 3, variant: {
          weight: 0.5, height: 12, width: 13, length: 14,
          inventory_items: [
            { required_quantity: 2, inventory: { id: "component-1" } },
            { required_quantity: 1, inventory: { id: "component-2" } },
          ],
        } }],
        shipping_address: {
          first_name: "Launch",
          last_name: "Gate",
          address_1: "32 Kiernan St",
          city: "Gwynneville",
          postal_code: "2500",
          country_code: "AU",
          province: "NSW",
        },
      } as never,
      {},
    );

    expect(createShipment).toHaveBeenCalledWith(
      expect.objectContaining({
        selected_rate_id: "rat_live_aramex_priority",
        service: "stale_aramex_economy",
        carrier_ids: ["stale-aramex"],
        label_type: "PDF",
        parcels: [expect.objectContaining({ weight: 0.5, height: 12, width: 13, length: 14 })],
      }),
    );
    expect(result.data).toMatchObject({
      selected_rate_id: "rat_live_aramex_priority",
      selected_rate: selectedRate,
      karrio_shipment_id: "shp_live_aramex_priority",
      tracking_number: "ARX123456789",
      label_url: "https://karrio.test/labels/shp_live_aramex_priority.pdf",
      tracking_url: "https://track.test/ARX123456789",
      carrier_name: "aramex_aunz",
      carrier_id: "Aramex",
    });
    expect(result.labels).toEqual([
      {
        tracking_number: "ARX123456789",
        tracking_url: "https://track.test/ARX123456789",
        label_url: "https://karrio.test/labels/shp_live_aramex_priority.pdf",
      },
    ]);
  });
});

it.each([5, 10])("uses exact measured parcels to calculate the %d-roll checkout charge, independent of line order", async qty => {
  const old = process.env.KARRIO_PACKING_PROFILES;
  const items = [{ quantity: qty - 2, variant_id: "qa-blue" }, { quantity: 2, variant_id: "qa-white" }];
  const first = { weight: 6.2, length: 42, width: 23, height: 18 };
  const measured = qty === 5 ? [first] : [first, { ...first, weight: 6.8 }];
  process.env.KARRIO_PACKING_PROFILES = JSON.stringify([{ items, parcels: measured }]);
  try {
    const service = new KarrioFulfillmentService({ logger }, defaultOptions);
    const fetchRates = jest.fn().mockResolvedValue({ rates: [{ id: "qa-rate", service: "aramex_priority", total_charge: qty === 5 ? 18.25 : 29.5 }] });
    getClient(service).client.fetchRates = fetchRates;
    const shipping_address = { city: "Boronia", postal_code: "3155", country_code: "AU" };
    for (const lines of [items, [...items].reverse()]) {
      await expect(service.calculatePrice({ service: "aramex_priority" }, {}, { shipping_address, items: lines } as never))
        .resolves.toEqual({ calculated_amount: qty === 5 ? 18.25 : 29.5, is_calculated_price_tax_inclusive: true });
    }
    const calls = fetchRates.mock.calls.map(([request]) => request.parcels);
    expect(calls).toEqual([measured.map(p => expect.objectContaining(p)), measured.map(p => expect.objectContaining(p))]);
    await expect(service.calculatePrice({}, {}, { shipping_address, items: [{ ...items[0], quantity: qty }] } as never))
      .rejects.toThrow("packing quote");
    expect(fetchRates).toHaveBeenCalledTimes(2);
  } finally {
    if (old === undefined) delete process.env.KARRIO_PACKING_PROFILES;
    else process.env.KARRIO_PACKING_PROFILES = old;
  }
});
