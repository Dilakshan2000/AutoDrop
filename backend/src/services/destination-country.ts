import crypto from "crypto";
import { prisma } from "../lib/prisma";
import {
  DEFAULT_DESTINATION_COUNTRY,
  SUPPORTED_COUNTRIES,
  getCountryByCode,
  getDefaultDestinationCountry,
  normalizeDestinationCountry,
  type SupportedCountry,
} from "../config/countries";

export type DestinationSettings = {
  destinationCountry: string;
  country: SupportedCountry;
  saved: boolean;
  isDefault: boolean;
  defaultCountry: string;
  countries: readonly SupportedCountry[];
};

/**
 * Saved destination for the Product Importer.
 *
 * Only a value explicitly saved by the user is persisted. When nothing has
 * been saved yet the default (United Kingdom) is returned, without writing it
 * to the database - the choice is never inferred from IP / browser / VPN.
 */
export async function getSavedDestinationCountry(
  userId: string,
): Promise<SupportedCountry> {
  const settings = await prisma.userSettings.findUnique({ where: { userId } });
  return getCountryByCode(settings?.destinationCountry) ?? getDefaultDestinationCountry();
}

export async function getDestinationSettings(
  userId: string,
): Promise<DestinationSettings> {
  const settings = await prisma.userSettings.findUnique({ where: { userId } });
  const savedCountry = settings?.destinationCountry
    ? getCountryByCode(settings.destinationCountry)
    : undefined;
  const country = savedCountry ?? getDefaultDestinationCountry();
  return {
    destinationCountry: country.code,
    country,
    saved: Boolean(savedCountry),
    isDefault: country.code === DEFAULT_DESTINATION_COUNTRY && !savedCountry,
    defaultCountry: DEFAULT_DESTINATION_COUNTRY,
    countries: SUPPORTED_COUNTRIES,
  };
}

/** Persist an explicit user selection. Returns null when the code is unsupported. */
export async function saveDestinationCountry(
  userId: string,
  value: unknown,
): Promise<SupportedCountry | null> {
  const code = normalizeDestinationCountry(value);
  const country = code ? getCountryByCode(code) : undefined;
  if (!country) return null;

  await prisma.userSettings.upsert({
    where: { userId },
    create: {
      id: crypto.randomUUID(),
      userId,
      destinationCountry: country.code,
    },
    update: {
      destinationCountry: country.code,
    },
  });
  return country;
}
