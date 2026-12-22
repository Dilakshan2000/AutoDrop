import { describe, it, expect, vi, beforeEach } from "vitest";

const prismaMock = vi.hoisted(() => ({
  product: {
    findMany: vi.fn(),
    count: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  exportLog: { create: vi.fn() },
  systemLog: { create: vi.fn() },
}));

vi.mock("../lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../services/logging", () => ({
  createSystemLog: vi.fn(),
}));

import {
  analyzeProductUrl,
  canonicalizeProductUrl,
  deduplicateProducts,
  buildCleanExport,
  assertExportHasRows,
  ExportError,
  productsToCsv,
  CSV_COLUMNS,
  DEFAULT_CSV_COLUMNS,
  type ExportProductRow,
} from "../services/csv.service";
import {
  createExportJob,
  getExportJob,
  getExportJobDownload,
  clearExportJobsForTests,
} from "../services/export-jobs.service";

function row(
  id: string,
  productId: string | null,
  overrides: Partial<ExportProductRow> = {},
): ExportProductRow {
  return {
    id,
    productId,
    productTitle: `Product ${id}`,
    productUrl: productId ? `https://www.aliexpress.com/item/${productId}.html` : null,
    productImage: `https://ae01.alicdn.com/kf/${id}.jpg`,
    ...overrides,
  };
}

/** Mock cursor pagination over a fixed array, honouring take/cursor. */
function mockProductPages(allRows: ExportProductRow[], pageSize = 500) {
  prismaMock.product.findMany.mockImplementation((args: any) => {
    let start = 0;
    if (args?.cursor?.id) {
      const index = allRows.findIndex((r) => r.id === args.cursor.id);
      start = index >= 0 ? index + (args.skip ?? 0) : allRows.length;
    }
    const take = args?.take ?? pageSize;
    return Promise.resolve(allRows.slice(start, start + take));
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  clearExportJobsForTests();
  prismaMock.product.count.mockResolvedValue(0);
  prismaMock.exportLog.create.mockResolvedValue({ id: "log-1" });
});

describe("canonical product URL normalization", () => {
  it("collapses AliExpress tracking URLs and host/path variants to the canonical item URL", () => {
    const expected = "https://www.aliexpress.com/item/1005001234567890.html";
    expect(
      canonicalizeProductUrl(
        "https://www.aliexpress.com/item/1005001234567890.html?spm=a2g0o.productlist.main.1&pdp_npi=abc&aff_fcid=xyz",
      ),
    ).toBe(expected);
    expect(
      canonicalizeProductUrl(
        "https://m.aliexpress.com/item/1005001234567890.html?gatewayAdapt=glo2usa#details",
      ),
    ).toBe(expected);
    expect(
      canonicalizeProductUrl(
        "https://www.aliexpress.us/item/1005001234567890.html?spm=xyz",
      ),
    ).toBe(expected);
    expect(
      canonicalizeProductUrl("aliexpress.com/i/1005001234567890.html"),
    ).toBe(expected);
    expect(
      analyzeProductUrl(
        "//www.aliexpress.com/item/1005001234567890.html?utm_source=x",
      ).aliExpressItemId,
    ).toBe("1005001234567890");
  });

  it("strips tracking params and sorts remaining params for other supplier URLs", () => {
    expect(
      canonicalizeProductUrl(
        "http://www.example-supplier.com/p/123?b=2&utm_source=ad&a=1&gclid=x#top",
      ),
    ).toBe("https://example-supplier.com/p/123?a=1&b=2");
  });

  it("returns null for missing or invalid URLs", () => {
    expect(analyzeProductUrl(null)).toMatchObject({
      present: false,
      valid: false,
      canonicalUrl: null,
    });
    expect(analyzeProductUrl("not a url")).toMatchObject({
      present: true,
      valid: false,
      canonicalUrl: null,
    });
    expect(canonicalizeProductUrl("")).toBeNull();
  });
});

describe("deduplicateProducts", () => {
  it("removes same product ID even when tracking URLs differ", () => {
    const products = [
      row("1", "1005001", {
        productUrl:
          "https://www.aliexpress.com/item/1005001.html?spm=a&aff_fcid=one",
      }),
      row("2", "1005001", {
        productUrl:
          "https://www.aliexpress.us/item/1005001.html?gatewayAdapt=glo2usa",
      }),
    ];
    const result = deduplicateProducts(products);
    expect(result.unique).toHaveLength(1);
    expect(result.unique[0].id).toBe("1");
    expect(result.duplicatesRemoved).toBe(1);
  });

  it("matches missing product IDs by canonical AliExpress URL and supplier ID", () => {
    const byUrl = deduplicateProducts([
      row("1", null, {
        productUrl: "https://www.aliexpress.com/item/1005002.html?spm=one",
      }),
      row("2", null, {
        productUrl: "https://m.aliexpress.com/item/1005002.html?spm=two",
      }),
    ]);
    expect(byUrl.unique).toHaveLength(1);
    expect(byUrl.duplicatesRemoved).toBe(1);

    const bySupplier = deduplicateProducts([
      row("3", null, { productUrl: null, supplierSku: "SKU-ABC" }),
      row("4", null, { productUrl: null, supplierSku: "sku-abc" }),
    ]);
    expect(bySupplier.unique).toHaveLength(1);
    expect(bySupplier.duplicatesRemoved).toBe(1);
  });

  it("keeps different product IDs with similar titles or similar images", () => {
    const products = [
      row("1", "111111", {
        productTitle: "Wireless Earbuds Pro Max",
        productImage: "https://ae01.alicdn.com/kf/same.jpg",
      }),
      row("2", "222222", {
        productTitle: "Wireless Earbuds Pro Max",
        productImage: "https://ae01.alicdn.com/kf/same.jpg",
      }),
    ];
    const result = deduplicateProducts(products);
    expect(result.unique).toHaveLength(2);
    expect(result.duplicatesRemoved).toBe(0);
  });

  it("keeps unverifiable records and reports them separately", () => {
    const products = [
      row("1", null, { productUrl: null }),
      row("2", null, { productUrl: "not a valid url" }),
    ];
    const result = deduplicateProducts(products);
    expect(result.unique).toHaveLength(2);
    expect(result.unverifiedIdentity).toBe(2);
    expect(result.invalidUrls).toBe(1);
  });
});

describe("buildCleanExport full-dataset scan", () => {
  it("exports 100 unique products unchanged", async () => {
    const rows = Array.from({ length: 100 }, (_, i) =>
      row(String(i + 1), String(1000000 + i)),
    );
    mockProductPages(rows);
    const result = await buildCleanExport({ where: {} });
    assertExportHasRows(result);
    expect(result.summary).toMatchObject({
      totalScanned: 100,
      uniqueProducts: 100,
      duplicatesRemoved: 0,
      exportedProducts: 100,
      skippedNonJpg: 0,
    });
    expect(result.rows).toHaveLength(100);
    expect(result.csv?.split("\r\n")).toHaveLength(101);
    expect(prismaMock.product.delete).not.toHaveBeenCalled();
    expect(prismaMock.product.deleteMany).not.toHaveBeenCalled();
  });

  it("exports 100 products containing 20 duplicates as 80 unique rows", async () => {
    const unique = Array.from({ length: 80 }, (_, i) =>
      row(String(i + 1), String(2000000 + i)),
    );
    const duplicates = Array.from({ length: 20 }, (_, i) =>
      row(`dup-${i}`, String(2000000 + i), {
        productUrl: `https://www.aliexpress.us/item/${2000000 + i}.html?spm=tracking${i}`,
      }),
    );
    mockProductPages([...unique, ...duplicates]);
    const result = await buildCleanExport({ where: {} });
    assertExportHasRows(result);
    expect(result.summary).toMatchObject({
      totalScanned: 100,
      uniqueProducts: 80,
      duplicatesRemoved: 20,
      exportedProducts: 80,
    });
    const csv = result.csv!;
    const ids = csv
      .split("\r\n")
      .slice(1)
      .map((line) => line.match(/item\/(\d+)\.html/)?.[1])
      .filter(Boolean);
    expect(ids).toHaveLength(80);
    expect(new Set(ids).size).toBe(80);
  });

  it("deduplicates across multiple batches and keeps different IDs with similar titles", async () => {
    mockProductPages([
      row("a", "3000001", { productTitle: "Same Title" }),
      row("b", "3000002", { productTitle: "Same Title" }),
      row("c", "3000001", { productTitle: "Same Title" }),
    ]);
    const result = await buildCleanExport({ where: {} });
    expect(result.summary.totalScanned).toBe(3);
    expect(result.summary.uniqueProducts).toBe(2);
    expect(result.summary.duplicatesRemoved).toBe(1);
    expect(result.rows.map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("scans thousands of products across paginated database records", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) =>
      row(`p-${i}`, String(4000000 + i)),
    );
    // Every 25th row is a duplicate of an earlier product.
    for (let i = 0; i < 100; i++) {
      rows.push(
        row(`dup-${i}`, String(4000000 + i), {
          productUrl: `https://m.aliexpress.com/item/${4000000 + i}.html?spm=dup`,
        }),
      );
    }
    mockProductPages(rows);
    const result = await buildCleanExport({ where: {} });
    expect(prismaMock.product.findMany.mock.calls.length).toBeGreaterThan(1);
    expect(result.summary.totalScanned).toBe(2600);
    expect(result.summary.uniqueProducts).toBe(2500);
    expect(result.summary.duplicatesRemoved).toBe(100);
    expect(result.summary.exportedProducts).toBe(2500);
    expect(result.rows).toHaveLength(2500);
  });

  it("reports empty datasets without fabricating rows", async () => {
    mockProductPages([]);
    const result = await buildCleanExport({ where: {} });
    expect(result.summary).toMatchObject({
      totalScanned: 0,
      uniqueProducts: 0,
      duplicatesRemoved: 0,
      exportedProducts: 0,
    });
    expect(() => assertExportHasRows(result)).toThrow(ExportError);
    expect(() => assertExportHasRows(result)).toThrow("No products to export");
  });

  it("preserves existing CSV columns, order and formatting", async () => {
    mockProductPages([
      row("1", "5000001", {
        productTitle: 'Widget, "Deluxe"',
        productImage: "https://ae01.alicdn.com/kf/a.jpg",
      }),
    ]);
    const result = await buildCleanExport({ where: {} });
    const csv = result.csv!;
    const [header, line] = csv.split("\r\n");
    expect(header).toBe("Name,Supplier,Supplier Link,eBay Link,Image");
    expect(line).toBe(
      '"Widget, ""Deluxe""",AliExpress,https://www.aliexpress.com/item/5000001.html,,https://ae01.alicdn.com/kf/a.jpg',
    );
    expect(CSV_COLUMNS.map((c) => c.key)).toEqual(DEFAULT_CSV_COLUMNS);
    expect(csv.includes("\ufeff")).toBe(false);
  });

  it("keeps existing non-JPG exclusion and reports it separately", async () => {
    mockProductPages([
      row("1", "6000001", {
        productImage: "https://ae01.alicdn.com/kf/a.png",
      }),
      row("2", "6000002", {
        productImage: "https://ae01.alicdn.com/kf/b.jpg",
      }),
    ]);
    const result = await buildCleanExport({ where: {} });
    expect(result.summary).toMatchObject({
      totalScanned: 2,
      uniqueProducts: 2,
      exportedProducts: 1,
      skippedNonJpg: 1,
    });
    expect(result.rows.map((r) => r.id)).toEqual(["2"]);
  });
});

describe("clean export jobs", () => {
  it("tracks stages and exposes the clean CSV download with actual summary", async () => {
    mockProductPages([
      row("1", "7000001"),
      row("2", "7000002"),
      row("3", "7000001"),
    ]);
    prismaMock.product.count.mockResolvedValue(3);

    const { jobId } = createExportJob({ userId: "user-1", where: {} });
    let job = getExportJob("user-1", jobId);
    for (let i = 0; i < 50; i++) {
      job = getExportJob("user-1", jobId);
      if (job?.status === "COMPLETED" || job?.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(job?.status).toBe("COMPLETED");
    expect(job?.summary).toMatchObject({
      totalScanned: 3,
      uniqueProducts: 2,
      duplicatesRemoved: 1,
      exportedProducts: 2,
    });
    expect(job?.fileSize).toBeGreaterThan(0);

    const download = getExportJobDownload("user-1", jobId);
    expect(download.status).toBe("ready");
    if (download.status === "ready") {
      const lines = download.csv.split("\r\n");
      expect(lines).toHaveLength(3);
      expect(download.summary.exportedProducts).toBe(2);
    }
    // Another user cannot see or download the job.
    expect(getExportJob("user-2", jobId)).toBeNull();
    expect(getExportJobDownload("user-2", jobId).status).toBe("not_found");
  });

  it("reuses an active job for the same user and selection instead of starting a duplicate scan", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    prismaMock.product.findMany.mockImplementation(async () => {
      await gate;
      return [row("1", "8000001")];
    });
    prismaMock.product.count.mockResolvedValue(1);

    const first = createExportJob({
      userId: "user-1",
      where: { importedById: "user-1", importJobId: { in: ["batch-a"] } },
      columns: ["name", "supplier"],
    });
    const second = createExportJob({
      userId: "user-1",
      where: { importedById: "user-1", importJobId: { in: ["batch-a"] } },
      columns: ["supplier", "name"],
    });
    expect(second.jobId).toBe(first.jobId);

    const otherSelection = createExportJob({
      userId: "user-1",
      where: { importedById: "user-1", importJobId: { in: ["batch-b"] } },
      columns: ["name", "supplier"],
    });
    expect(otherSelection.jobId).not.toBe(first.jobId);

    const otherUser = createExportJob({
      userId: "user-2",
      where: { importedById: "user-2", importJobId: { in: ["batch-a"] } },
      columns: ["name", "supplier"],
    });
    expect(otherUser.jobId).not.toBe(first.jobId);

    release();
    for (let i = 0; i < 50; i++) {
      const job = getExportJob("user-1", first.jobId);
      if (job?.status === "COMPLETED" || job?.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(getExportJob("user-1", first.jobId)?.status).toBe("COMPLETED");
  });

  it("fails empty export jobs with a clear error", async () => {
    mockProductPages([]);
    const { jobId } = createExportJob({ userId: "user-1", where: {} });
    let job = getExportJob("user-1", jobId);
    for (let i = 0; i < 50; i++) {
      job = getExportJob("user-1", jobId);
      if (job?.status === "COMPLETED" || job?.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(job?.status).toBe("FAILED");
    expect(job?.error).toBe("No products to export");
    expect(getExportJobDownload("user-1", jobId).status).toBe("failed");
  });
});

describe("productsToCsv sanity", () => {
  it("keeps supplier short link based on productId", () => {
    const csv = productsToCsv([
      {
        productId: "1234567",
        productTitle: "Test",
        productUrl: "https://www.aliexpress.com/item/1234567.html?spm=x",
        productImage: "//ae01.alicdn.com/kf/a.jpg",
      },
    ]);
    expect(csv.split("\r\n")[1]).toContain(
      "https://www.aliexpress.com/item/1234567.html",
    );
    expect(csv.split("\r\n")[1]).toContain("https://ae01.alicdn.com/kf/a.jpg");
  });
});
