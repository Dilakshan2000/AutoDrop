/**
 * Destination countries supported by the Product Importer selector.
 * Keep in sync with backend/src/config/countries.ts.
 */
export type CountryOption = {
  code: string;
  name: string;
  flag: string;
};

export const DEFAULT_DESTINATION_COUNTRY = "GB";

export const SUPPORTED_COUNTRIES: readonly CountryOption[] = [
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

export function getCountryByCode(code?: string | null): CountryOption | undefined {
  if (!code) return undefined;
  return COUNTRY_BY_CODE.get(String(code).trim().toUpperCase());
}

export function getDefaultCountry(): CountryOption {
  return COUNTRY_BY_CODE.get(DEFAULT_DESTINATION_COUNTRY)!;
}
