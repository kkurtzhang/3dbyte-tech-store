import {
  buildParcelsFromItems,
  buildRecipientAddress,
  buildShipperAddress,
} from "../utils";

describe("Karrio payload utilities", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      STORE_SHIPPER_NAME: "Australia Warehouse",
      STORE_SHIPPER_ADDRESS: "1 Bellevue Parade",
      STORE_SHIPPER_CITY: "New Town",
      STORE_SHIPPER_STATE: "tas",
      STORE_SHIPPER_POSTAL: "7008",
      STORE_SHIPPER_COUNTRY: "au",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("normalizes Karrio address country and state codes to uppercase", () => {
    expect(buildShipperAddress()).toEqual(
      expect.objectContaining({
        country_code: "AU",
        state_code: "TAS",
      })
    );

    expect(
      buildRecipientAddress({
        address_1: "40 crown st",
        city: "Wollongong",
        country_code: "au",
        postal_code: "2500",
        province: "nsw",
      })
    ).toEqual(
      expect.objectContaining({
        country_code: "AU",
        state_code: "NSW",
      })
    );
  });

  it("uses the configured warehouse fallback when shipper env fields are missing", () => {
    process.env = { ...originalEnv };

    expect(buildShipperAddress()).toEqual(
      expect.objectContaining({
        address_line1: "1 Bellevue Parade",
        city: "New Town",
        company_name: "3D BYTE TECH",
        country_code: "AU",
        person_name: "Kurt",
        postal_code: "7008",
        residential: false,
        state_code: "TAS",
      })
    );
  });

  it("builds Karrio parcel payload fields expected by the rates API", () => {
    expect(buildParcelsFromItems([{ variant: { weight: 1, height: 12, width: 13, length: 14 }, quantity: 1 }])).toEqual([
      expect.objectContaining({
        dimension_unit: "CM",
        height: expect.any(Number),
        is_document: false,
        length: expect.any(Number),
        packaging_type: "your_packaging",
        weight: 1,
        weight_unit: "KG",
        width: expect.any(Number),
      }),
    ]);
  });
});

describe("measured packed shipments", () => {
  const variantA = { id: "fixture-a", weight: 1.1, length: 22, width: 22, height: 8 };
  const variantB = { id: "fixture-b", weight: 1.2, length: 25, width: 24, height: 10 };
  const carton = { weight: 6.4, length: 41, width: 36, height: 21 };
  const previous = process.env.KARRIO_PACKING_PROFILES;
  beforeEach(() => { delete process.env.KARRIO_PACKING_PROFILES; });
  afterEach(() => {
    if (previous === undefined) delete process.env.KARRIO_PACKING_PROFILES;
    else process.env.KARRIO_PACKING_PROFILES = previous;
  });

  it.each([5, 10])("uses measured exact %d-roll profiles for any line order, including split quantities", count => {
    const a = count - 2;
    process.env.KARRIO_PACKING_PROFILES = JSON.stringify([{
      items: [{ variant_id: variantA.id, quantity: a }, { variant_id: variantB.id, quantity: 2 }],
      parcels: count === 5 ? [carton] : [carton, { ...carton, weight: 6.9 }],
    }]);
    const original = buildParcelsFromItems([{ variant: variantA, quantity: a }, { variant: variantB, quantity: 2 }]);
    expect(original).toEqual(count === 5
      ? [expect.objectContaining(carton)]
      : [expect.objectContaining(carton), expect.objectContaining({ ...carton, weight: 6.9 })]);
    expect(buildParcelsFromItems([
      { variant: variantB, quantity: 2 },
      { variant: variantA, quantity: 1 },
      { variant: variantA, quantity: a - 1 },
    ])).toEqual(original);
    expect(() => buildParcelsFromItems([{ variant: variantA, quantity: a + 1 }, { variant: variantB, quantity: 2 }]))
      .toThrow("packing quote");
  });

  it("does not infer a mixed carton, duplicate-quantity carton, or missing single-unit dimensions", () => {
    const a = { variant: variantA, quantity: 5 };
    const b = { variant: variantB, quantity: 5 };
    for (const items of [[a, b], [b, a], [a], [{ quantity: 1, variant: { weight: 1 } }], []]) {
      expect(() => buildParcelsFromItems(items)).toThrow("packing quote");
    }
  });

  it("supports a measured fixed bundle and ignores only explicitly non-shipping lines", () => {
    const bundle = { ...variantA, id: "fixture-boxed-kit", weight: 3.2 };
    expect(buildParcelsFromItems([{ quantity: 1, variant: bundle }, { requires_shipping: false, quantity: 1 }]))
      .toEqual([expect.objectContaining({ weight: 3.2, height: 8, width: 22, length: 22 })]);
  });

  it("fails closed on invalid or ambiguous matched configuration", () => {
    const item = { quantity: 1, variant: variantA };
    const packing = { items: [{ variant_id: variantA.id, quantity: 1 }], parcels: [carton] };
    for (const input of ["{", JSON.stringify([packing, packing]), JSON.stringify([{ ...packing, parcels: [{ ...carton, width: 0 }] }])]) {
      process.env.KARRIO_PACKING_PROFILES = input;
      expect(() => buildParcelsFromItems([item])).toThrow("packing quote");
    }
  });
});
