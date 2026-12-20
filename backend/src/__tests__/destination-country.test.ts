import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../lib/prisma", () => ({
  prisma: {
    userSettings: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    systemLog: { create: vi.fn() },
  },
}));

vi.mock("../services/logging", () => ({
  createSystemLog: vi.fn(),
}));

import {
  DEFAULT_DESTINATION_COUNTRY,
  SUPPORTED_COUNTRIES,
  getCountryByCode,
  normalizeDestinationCountry,
} from "../config/countries";
import {
  getDestinationSettings,
  getSavedDestinationCountry,
  saveDestinationCountry,
} from "../services/destination-country";
import {
  getImporterSettings,
  updateDestinationCountry,
} from "../controllers/settings.controller";
import { prisma } from "../lib/prisma";

beforeEach(() => {
  vi.resetAllMocks();
});

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: undefined,
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((body: any) => {
      res.body = body;
      return res;
    }),
  };
  return res;
}

describe("supported destination countries", () => {
  it("includes all required countries with flags and full names", () => {
    const byCode = new Map(SUPPORTED_COUNTRIES.map((c) => [c.code, c]));
    expect(DEFAULT_DESTINATION_COUNTRY).toBe("GB");
    expect(SUPPORTED_COUNTRIES).toHaveLength(11);
    expect(byCode.get("GB")).toMatchObject({
      name: "United Kingdom",
      flag: "🇬🇧",
    });
    expect(byCode.get("US")).toMatchObject({
      name: "United States",
      flag: "🇺🇸",
    });
    expect(byCode.get("AU")).toMatchObject({ name: "Australia", flag: "🇦🇺" });
    expect(byCode.get("CA")).toMatchObject({ name: "Canada", flag: "🇨🇦" });
    expect(byCode.get("DE")).toMatchObject({ name: "Germany", flag: "🇩🇪" });
    expect(byCode.get("FR")).toMatchObject({ name: "France", flag: "🇫🇷" });
    expect(byCode.get("ES")).toMatchObject({ name: "Spain", flag: "🇪🇸" });
    expect(byCode.get("IT")).toMatchObject({ name: "Italy", flag: "🇮🇹" });
    expect(byCode.get("NL")).toMatchObject({ name: "Netherlands", flag: "🇳🇱" });
    expect(byCode.get("BE")).toMatchObject({ name: "Belgium", flag: "🇧🇪" });
    expect(byCode.get("SG")).toMatchObject({ name: "Singapore", flag: "🇸🇬" });
  });

  it("normalises valid codes and rejects unsupported ones", () => {
    expect(normalizeDestinationCountry(" us ")).toBe("US");
    expect(normalizeDestinationCountry("gb")).toBe("GB");
    expect(normalizeDestinationCountry("XX")).toBeNull();
    expect(normalizeDestinationCountry("")).toBeNull();
    expect(normalizeDestinationCountry(null)).toBeNull();
    expect(getCountryByCode("au")?.name).toBe("Australia");
  });
});

describe("destination country persistence", () => {
  it("defaults to United Kingdom when no saved setting exists", async () => {
    vi.mocked(prisma.userSettings.findUnique).mockResolvedValue(null);
    const country = await getSavedDestinationCountry("user-1");
    expect(country.code).toBe("GB");
    expect(country.name).toBe("United Kingdom");
    // Reading the default must not persist anything.
    expect(prisma.userSettings.upsert).not.toHaveBeenCalled();
  });

  it("returns the saved destination and survives later reads", async () => {
    vi.mocked(prisma.userSettings.findUnique).mockResolvedValue({
      id: "settings-1",
      userId: "user-1",
      destinationCountry: "US",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);
    const country = await getSavedDestinationCountry("user-1");
    expect(country.code).toBe("US");
    expect(country.name).toBe("United States");
  });

  it("falls back to UK if a stored value is no longer supported", async () => {
    vi.mocked(prisma.userSettings.findUnique).mockResolvedValue({
      id: "settings-1",
      userId: "user-1",
      destinationCountry: "XX",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);
    const settings = await getDestinationSettings("user-1");
    expect(settings.destinationCountry).toBe("GB");
    expect(settings.saved).toBe(false);
    expect(settings.isDefault).toBe(true);
  });

  it("saves only an explicit, validated selection via upsert", async () => {
    vi.mocked(prisma.userSettings.upsert).mockResolvedValue({} as any);
    const saved = await saveDestinationCountry("user-1", "us");
    expect(saved).toMatchObject({ code: "US", name: "United States" });
    expect(prisma.userSettings.upsert).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      create: expect.objectContaining({
        userId: "user-1",
        destinationCountry: "US",
      }),
      update: { destinationCountry: "US" },
    });
  });

  it("rejects unsupported codes without writing", async () => {
    const saved = await saveDestinationCountry("user-1", "XX");
    expect(saved).toBeNull();
    expect(prisma.userSettings.upsert).not.toHaveBeenCalled();
  });

  it("updating to Australia persists AU", async () => {
    vi.mocked(prisma.userSettings.upsert).mockResolvedValue({} as any);
    vi.mocked(prisma.userSettings.findUnique).mockResolvedValue({
      id: "settings-1",
      userId: "user-1",
      destinationCountry: "AU",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);
    const saved = await saveDestinationCountry("user-1", "AU");
    expect(saved?.code).toBe("AU");
    expect(prisma.userSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { destinationCountry: "AU" } }),
    );
  });
});

describe("importer settings controller", () => {
  it("GET returns default UK without saving when nothing exists", async () => {
    vi.mocked(prisma.userSettings.findUnique).mockResolvedValue(null);
    const req: any = { user: { id: "user-1" } };
    const res = makeRes();
    await getImporterSettings(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.destinationCountry).toBe("GB");
    expect(res.body.country).toMatchObject({
      code: "GB",
      name: "United Kingdom",
      flag: "🇬🇧",
    });
    expect(res.body.saved).toBe(false);
    expect(res.body.isDefault).toBe(true);
    expect(res.body.countries).toHaveLength(11);
    expect(prisma.userSettings.upsert).not.toHaveBeenCalled();
  });

  it("PUT rejects an unsupported country with 400", async () => {
    const req: any = {
      user: { id: "user-1" },
      body: { countryCode: "XX" },
    };
    const res = makeRes();
    await updateDestinationCountry(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Unsupported destination country/);
    expect(prisma.userSettings.upsert).not.toHaveBeenCalled();
  });

  it("PUT rejects a missing country code with 400", async () => {
    const req: any = { user: { id: "user-1" }, body: {} };
    const res = makeRes();
    await updateDestinationCountry(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/required/i);
  });

  it("PUT saves US and returns the saved selection", async () => {
    vi.mocked(prisma.userSettings.upsert).mockResolvedValue({} as any);
    vi.mocked(prisma.userSettings.findUnique).mockResolvedValue({
      id: "settings-1",
      userId: "user-1",
      destinationCountry: "US",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);
    const req: any = { user: { id: "user-1" }, body: { countryCode: "US" } };
    const res = makeRes();
    await updateDestinationCountry(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.destinationCountry).toBe("US");
    expect(res.body.country).toMatchObject({ name: "United States" });
    expect(res.body.saved).toBe(true);
    expect(prisma.userSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1" },
        update: { destinationCountry: "US" },
      }),
    );
  });

  it("PUT requires authentication", async () => {
    const req: any = { body: { countryCode: "US" } };
    const res = makeRes();
    await updateDestinationCountry(req, res);
    expect(res.statusCode).toBe(401);
  });
});
