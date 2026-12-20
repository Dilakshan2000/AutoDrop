/**
 * Countries supported by the Product Importer destination selector.
 *
 * Add a new entry here (and in frontend/src/lib/countries.ts) to make another
 * destination available. The 2-letter ISO code is sent to AliExpress as
 * `countryCode` (text search) and `ship_to_country` (product availability).
 */
export type SupportedCountry = {
  code: string;
  name: string;
  flag: string;
};

export const DEFAULT_DESTINATION_COUNTRY = "GB";

export const SUPPORTED_COUNTRIES: readonly SupportedCountry[] = [
  { code: "GB", name: "United Kingdom", flag: "🇬🇧" },
  { code: "US", name: "United States", flag: "🇺🇸" },
  { code: "AU", name: "Australia", flag: "🇦🇺" },
  { code: "CA", name: "Canada", flag: "🇨🇦" },
  { code: "DE", name: "Germany", flag: "🇩🇪" },
  { code: "FR", name: "France", flag: "🇫🇷" },
  { code: "ES", name: "Spain", flag: "🇪🇸" },
  { code: "IT", name: "Italy", flag: "🇮🇹" },
  { code: "NL", name: "Netherlands", flag: "🇳🇱" },
  { code: "BE", name: "Belgium", flag: "🇧🇪" },
  { code: "SG", name: "Singapore", flag: "🇸🇬" },
] as const;

const COUNTRY_BY_CODE = new Map(
  SUPPORTED_COUNTRIES.map((country) => [country.code, country]),
);

/** Normalise user input ("us", " us ") to a supported uppercase code, or null. */
export function normalizeDestinationCountry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return COUNTRY_BY_CODE.has(code) ? code : null;
}

export function getCountryByCode(value: unknown): SupportedCountry | undefined {
  const code = normalizeDestinationCountry(value);
  return code ? COUNTRY_BY_CODE.get(code) : undefined;
}

export function getDefaultDestinationCountry(): SupportedCountry {
  return COUNTRY_BY_CODE.get(DEFAULT_DESTINATION_COUNTRY)!;
}
