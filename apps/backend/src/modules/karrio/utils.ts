import type { KarrioAddress, KarrioParcel } from "./types";

export const DEFAULT_SHIPPER_ADDRESS = {
  person_name: "Kurt",
  company_name: "3D BYTE TECH",
  address_line1: "1 Bellevue Parade",
  city: "New Town",
  state_code: "TAS",
  postal_code: "7008",
  country_code: "AU",
  residential: false,
} as const;

export function normalizeAddressCode(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim().toUpperCase();
  return normalized || undefined;
}

function stringFromEnv(value: string | undefined, fallback: string): string {
  const normalized = value?.trim();
  return normalized || fallback;
}

export function buildShipperAddress(): KarrioAddress {
  return {
    person_name: stringFromEnv(
      process.env.STORE_SHIPPER_NAME,
      DEFAULT_SHIPPER_ADDRESS.person_name
    ),
    company_name: stringFromEnv(
      process.env.STORE_SHIPPER_COMPANY,
      DEFAULT_SHIPPER_ADDRESS.company_name
    ),
    address_line1: stringFromEnv(
      process.env.STORE_SHIPPER_ADDRESS,
      DEFAULT_SHIPPER_ADDRESS.address_line1
    ),
    city: stringFromEnv(process.env.STORE_SHIPPER_CITY, DEFAULT_SHIPPER_ADDRESS.city),
    state_code:
      normalizeAddressCode(process.env.STORE_SHIPPER_STATE) ||
      DEFAULT_SHIPPER_ADDRESS.state_code,
    postal_code: stringFromEnv(
      process.env.STORE_SHIPPER_POSTAL,
      DEFAULT_SHIPPER_ADDRESS.postal_code
    ),
    country_code:
      normalizeAddressCode(process.env.STORE_SHIPPER_COUNTRY) ||
      DEFAULT_SHIPPER_ADDRESS.country_code,
    phone_number: process.env.STORE_SHIPPER_PHONE?.trim() || undefined,
    residential: false,
  };
}

export function buildRecipientAddress(
  address: Record<string, unknown>
): KarrioAddress {
  return {
    person_name:
      `${address.first_name || ""} ${address.last_name || ""}`.trim(),
    address_line1: (address.address_1 as string) || "",
    address_line2: (address.address_2 as string) || undefined,
    city: (address.city as string) || "",
    state_code: normalizeAddressCode(address.province),
    postal_code: (address.postal_code as string) || "",
    country_code: normalizeAddressCode(address.country_code) || "",
    phone_number: (address.phone as string) || undefined,
    residential:
      typeof address.residential === "boolean" ? address.residential : true,
  };
}

type WeightedItem = {
  variant?: Record<string, unknown> | null;
  variant_id?: unknown;
  quantity?: unknown;
  requires_shipping?: boolean;
};

export class KarrioPackingUnavailable extends Error {
  constructor() {
    super("Delivery needs a packing quote for these items. Contact us for shipping options.");
    this.name = "KarrioPackingUnavailable";
  }
}

function measuredParcel(value: unknown): KarrioParcel | undefined {
  if (!value || typeof value !== "object") return;
  const { weight, width, height, length } = value as Record<string, unknown>;
  if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 ||
      typeof width !== "number" || !Number.isFinite(width) || width <= 0 ||
      typeof height !== "number" || !Number.isFinite(height) || height <= 0 ||
      typeof length !== "number" || !Number.isFinite(length) || length <= 0) return;
  return { weight, width, height, length, weight_unit: "KG", dimension_unit: "CM",
    is_document: false, packaging_type: "your_packaging" };
}

function composition(items: WeightedItem[]): string | undefined {
  const counts = new Map<string, number>();
  for (const item of items) {
    const id = item.variant_id ?? item.variant?.id;
    if (typeof id !== "string" || !id || typeof item.quantity !== "number" ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1) return;
    const count = (counts.get(id) ?? 0) + item.quantity;
    if (!Number.isSafeInteger(count)) return;
    counts.set(id, count);
  }
  return JSON.stringify([...counts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

/** Only exact measured packings may override single-unit dimensions. No packing estimate. */
export function buildParcelsFromItems(items: WeightedItem[]): KarrioParcel[] {
  const physical = items.filter(item => item.requires_shipping !== false);
  const key = composition(physical);
  const raw = process.env.KARRIO_PACKING_PROFILES?.trim();
  if (key && physical.length && raw) {
    let profiles: unknown;
    try { profiles = JSON.parse(raw); } catch { throw new KarrioPackingUnavailable(); }
    if (!Array.isArray(profiles)) throw new KarrioPackingUnavailable();
    const matches = profiles.filter(profile => profile && Array.isArray(profile.items) &&
      profile.items.every((item: unknown) => item && typeof item === "object") &&
      composition(profile.items) === key);
    if (matches.length > 1) throw new KarrioPackingUnavailable();
    if (matches.length === 1) {
      const parcels: unknown = matches[0].parcels;
      if (!Array.isArray(parcels) || !parcels.length) throw new KarrioPackingUnavailable();
      return parcels.map(value => {
        const parcel = measuredParcel(value);
        if (!parcel) throw new KarrioPackingUnavailable();
        return parcel;
      });
    }
  }
  if (physical.length === 1 && physical[0].quantity === 1) {
    const parcel = measuredParcel(physical[0].variant);
    if (parcel) return [parcel];
  }
  throw new KarrioPackingUnavailable();
}
