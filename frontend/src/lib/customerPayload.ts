import type { Customer, CustomerInput } from "../types";

/**
 * The customer form's input turned into what the server takes: the map picker's locationLat / locationLng
 * become lat / lng, and an empty credit-limit field means "no limit" (null), not 0 — Mongoose would
 * otherwise cast "" to 0 and every future estimate would warn.
 */
export function customerPayload(v: CustomerInput): Partial<Customer> {
  const { id: _id, locationLat, locationLng, creditLimit, ...rest } = v;
  return {
    ...rest,
    ...(locationLat != null ? { lat: locationLat } : {}),
    ...(locationLng != null ? { lng: locationLng } : {}),
    ...("creditLimit" in v ? { creditLimit: creditLimit === "" || creditLimit == null ? null : Number(creditLimit) } : {}),
  };
}
