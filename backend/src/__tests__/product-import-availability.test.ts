import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  searchProducts: vi.fn(),
  checkProductAvailability: vi.fn(),
  createSystemLog: vi.fn(),
}));

const prismaMock = vi.hoisted(() => ({
  apiConfig: { findUnique: vi.fn() },
  userSettings: { findUnique: vi.fn(), upsert: vi.fn() },
  product: { findMany: vi.fn(), createMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  importJob: { findUnique: vi.fn(), update: vi.fn() },
  systemLog: { create: vi.fn() },
}));

vi.mock("../lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../lib/encryption", () => ({ decrypt: vi.fn(() => "decrypted") }));
vi.mock("../services/logging", () => ({
  createSystemLog: mocks.createSystemLog,
}));
vi.mock("../services/aliexpress-client", () => ({
  AliExpressClient: class {
    searchProducts = mocks.searchProducts;
    checkProductAvailability = mocks.checkProductAvailability;
  },
}));

import { ProductService } from "../services/product.service";
import type { AliExpressProduct, ImportProgress } from "../types";

function product(id: string, title: string): AliExpressProduct {
  return {
    productId: id,
    productTitle: title,
    productUrl: `https://www.aliexpress.com/item/${id}.html`,
    productImage: `https://ae01.alicdn.com/kf/uniqueimage${id}.jpg`,
    supplierPrice: 10,
    currency: "USD",
  };
}

function searchPage(products: AliExpressProduct[]) {
  return {
    products,
    pageIndex: 1,
    pageSize: 50,
    totalCount: products.length,
    hasMore: false,
  };
}

const AVAILABLE = {
  status: "AVAILABLE" as const,
  reason: "Delivery to US confirmed by AliExpress",
  deliveryTime: 5,
  availableStock: 20,
  productStatusType: "onSelling",
};
const UNAVAILABLE_PROHIBITED = {
  status: "UNAVAILABLE" as const,
  reason: "SHIP_TO_COUNTRY_PROHIBITED",
};
const UNAVAILABLE_OFFLINE = {
  status: "UNAVAILABLE" as const,
  reason: "Product is not on sale (status: offline)",
};
const UNVERIFIED = {
  status: "UNVERIFIED" as const,
  reason: "System Error",
};

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.apiConfig.findUnique.mockResolvedValue({
    id: "cfg-1",
    appKey: "app-key",
    appSecret: "enc-secret",
    accessToken: "enc-token",
  });
  prismaMock.product.findMany.mockResolvedValue([]);
  prismaMock.product.createMany.mockImplementation((args: any) =>
    Promise.resolve({ count: args.data.length }),
  );
  prismaMock.importJob.findUnique.mockResolvedValue({ status: "RUNNING" });
  mocks.createSystemLog.mockResolvedValue({ id: "log-1" });
});

describe("ProductService.importProducts destination availability", () => {
  it("uses saved country, verifies delivery, skips unavailable/unverified and continues importing available products", async () => {
    prismaMock.userSettings.findUnique.mockResolvedValue({
      userId: "user-1",
      destinationCountry: "US",
    });
    mocks.searchProducts.mockResolvedValue(
      searchPage([
        product("1001", "Widget Alpha One"),
        product("1002", "Widget Beta Two"),
        product("1003", "Widget Gamma Three"),
        product("1004", "Widget Delta Four"),
      ]),
    );
    mocks.checkProductAvailability.mockImplementation(
      (_cfg: string, id: string, _country: string) => {
        if (id === "1001") return Promise.resolve(UNAVAILABLE_PROHIBITED);
        if (id === "1002") return Promise.resolve(UNVERIFIED);
        if (id === "1003") return Promise.resolve(AVAILABLE);
        return Promise.resolve(UNAVAILABLE_OFFLINE);
      },
    );

    const progress: ImportProgress[] = [];
    const service = new ProductService();
    const result = await service.importProducts({
      jobId: "job-1",
      apiConfigId: "cfg-1",
      userId: "user-1",
      filters: { keyword: "widget" },
      requestedCount: 2,
      onProgress: (p) => {
        progress.push(p);
      },
    });

    // Search and per-product checks both use the saved destination (US).
    expect(mocks.searchProducts).toHaveBeenCalledTimes(1);
    expect(mocks.searchProducts.mock.calls[0][1]).toMatchObject({
      keyword: "widget",
      destinationCountry: "US",
    });
    expect(mocks.checkProductAvailability).toHaveBeenCalledTimes(4);
    for (const call of mocks.checkProductAvailability.mock.calls) {
      expect(call[0]).toBe("cfg-1");
      expect(call[2]).toBe("US");
    }

    // Only the confirmed-available product is inserted, with destination metadata.
    expect(prismaMock.product.createMany).toHaveBeenCalledTimes(1);
    const insertedRows = prismaMock.product.createMany.mock.calls[0][0].data;
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      productId: "1003",
      destinationCountry: "US",
      availableStock: 20,
    });

    expect(result).toMatchObject({
      imported: 1,
      duplicates: 0,
      failed: 0,
      retrieved: 4,
      processed: 4,
      destinationCountry: "US",
      destinationCountryName: "United States",
      checked: 4,
      available: 1,
      unavailable: 2,
      unverified: 1,
      skipped: 3,
    });
    expect(result.note).toContain(
      "2 products unavailable for delivery to United States — Skipped.",
    );
    expect(result.note).toContain(
      "1 product(s) could not be verified for delivery to United States",
    );

    // Progress reports availability counters too.
    const lastProgress = progress[progress.length - 1];
    expect(lastProgress).toMatchObject({
      destinationCountry: "US",
      destinationCountryName: "United States",
      checkedCount: 4,
      availableCount: 1,
      unavailableCount: 2,
      unverifiedCount: 1,
      skippedCount: 3,
      importedCount: 1,
    });

    // Per-product logs carry the clear unavailable / unverified messages.
    const unavailableLogs = mocks.createSystemLog.mock.calls.filter(
      (call: any[]) =>
        call[0]?.message ===
        "Product unavailable for delivery to United States — Skipped.",
    );
    expect(unavailableLogs).toHaveLength(2);
    expect(unavailableLogs.map((call: any[]) => call[0].meta.productId).sort()).toEqual([
      "1001",
      "1004",
    ]);
    const unverifiedLogs = mocks.createSystemLog.mock.calls.filter((call: any[]) =>
      /could not be verified for delivery to United States/.test(
        call[0]?.message ?? "",
      ),
    );
    expect(unverifiedLogs).toHaveLength(1);
    expect(unverifiedLogs[0][0].meta.productId).toBe("1002");
  });

  it("defaults to United Kingdom when no destination was saved and ignores request destination", async () => {
    prismaMock.userSettings.findUnique.mockResolvedValue(null);
    mocks.searchProducts.mockResolvedValue(
      searchPage([product("2001", "Widget Solo Product")]),
    );
    mocks.checkProductAvailability.mockResolvedValue(AVAILABLE);

    const service = new ProductService();
    const result = await service.importProducts({
      jobId: "job-2",
      apiConfigId: "cfg-1",
      userId: "user-1",
      // Even if a caller passes another destination, the saved/default one wins.
      filters: { keyword: "widget", destinationCountry: "US" },
      requestedCount: 5,
    });

    expect(mocks.searchProducts.mock.calls[0][1]).toMatchObject({
      destinationCountry: "GB",
    });
    expect(mocks.checkProductAvailability).toHaveBeenCalledWith(
      "cfg-1",
      "2001",
      "GB",
    );
    expect(prismaMock.product.createMany.mock.calls[0][0].data[0]).toMatchObject({
      productId: "2001",
      destinationCountry: "GB",
    });
    expect(result).toMatchObject({
      imported: 1,
      destinationCountry: "GB",
      destinationCountryName: "United Kingdom",
      checked: 1,
      available: 1,
      unavailable: 0,
      unverified: 0,
      skipped: 0,
    });
  });

  it("reports an unavailable-only import with the exact skip message and imports nothing", async () => {
    prismaMock.userSettings.findUnique.mockResolvedValue(null);
    mocks.searchProducts.mockResolvedValue(
      searchPage([product("3001", "Widget Blocked Product")]),
    );
    mocks.checkProductAvailability.mockResolvedValue(UNAVAILABLE_PROHIBITED);

    const service = new ProductService();
    const result = await service.importProducts({
      jobId: "job-3",
      apiConfigId: "cfg-1",
      userId: "user-1",
      filters: { keyword: "widget" },
      requestedCount: 1,
    });

    expect(prismaMock.product.createMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      imported: 0,
      checked: 1,
      available: 0,
      unavailable: 1,
      unverified: 0,
      skipped: 1,
    });
    expect(result.note).toBe(
      "No products were imported. Product unavailable for delivery to United Kingdom — Skipped.",
    );
    expect(mocks.createSystemLog).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Product unavailable for delivery to United Kingdom — Skipped.",
      }),
    );
  });

  it("does not import products whose availability check is unverified", async () => {
    prismaMock.userSettings.findUnique.mockResolvedValue({
      userId: "user-1",
      destinationCountry: "AU",
    });
    mocks.searchProducts.mockResolvedValue(
      searchPage([product("4001", "Widget Doubtful Product")]),
    );
    mocks.checkProductAvailability.mockResolvedValue(UNVERIFIED);

    const service = new ProductService();
    const result = await service.importProducts({
      jobId: "job-4",
      apiConfigId: "cfg-1",
      userId: "user-1",
      filters: { keyword: "widget" },
      requestedCount: 1,
    });

    expect(prismaMock.product.createMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      imported: 0,
      checked: 1,
      available: 0,
      unavailable: 0,
      unverified: 1,
      skipped: 1,
    });
    expect(result.note).toContain(
      "1 product(s) could not be verified for delivery to Australia",
    );
  });
});
