import { prisma } from "../lib/prisma";
import { createSystemLog } from "./logging";
import { LogLevel } from "../types";

/**
 * CSV layout used for the ClickDrop / eBay uploader import:
 *   Name, Supplier, Supplier Link, eBay Link, Image
 * Every column is computed from the stored product.
 */
export const CSV_COLUMNS = [
  { key: "name", label: "Name" },
  { key: "supplier", label: "Supplier" },
  { key: "supplierLink", label: "Supplier Link" },
  { key: "ebayLink", label: "eBay Link" },
  { key: "image", label: "Image" },
] as const;

export type CsvColumnKey = (typeof CSV_COLUMNS)[number]["key"];

export const DEFAULT_CSV_COLUMNS: string[] = CSV_COLUMNS.map((c) => c.key);

/** Keep only known columns; fall back to the full layout if none are valid. */
export function sanitizeColumns(columns?: string[]): string[] {
  const valid = (columns ?? []).filter((c) =>
    CSV_COLUMNS.some((col) => col.key === c),
  );
  return valid.length ? valid : DEFAULT_CSV_COLUMNS;
}

const clean = (v: unknown): string =>
  v == null ? "" : String(v).replace(/\s+/g, " ").trim();

function columnValue(p: any, key: string): string {
  switch (key) {
    case "name":
      return clean(p.productTitle);
    case "supplier":
      return "AliExpress";
    case "supplierLink": {
      // Canonical short item link, e.g. https://www.aliexpress.com/item/1000008098265.html
      const id = clean(p.productId);
      if (id) return `https://www.aliexpress.com/item/${id}.html`;
      return clean(p.productUrl);
    }
    case "ebayLink":
      return ""; // filled in later, once the item is listed on eBay
    case "image": {
      const img = clean(p.productImage);
      return img.startsWith("//") ? `https:${img}` : img;
    }
    default:
      return "";
  }
}

/**
 * The eBay uploader extension only opens CSVs whose product images are JPG.
 * A single .png image link makes the whole file fail, so such products are
 * left out of the export. Products with no image at all are kept.
 */
export function hasJpgImage(url?: string | null): boolean {
  const clean = String(url ?? "")
    .trim()
    .split("?")[0];
  if (!clean) return true;
  return /\.jpe?g$/i.test(clean);
}

export function splitExportable<T extends { productImage?: string | null }>(
  products: T[],
): { rows: T[]; skipped: number } {
  const rows = products.filter((p) => hasJpgImage(p.productImage));
  return { rows, skipped: products.length - rows.length };
}

export function escapeCsv(value: any): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (
    str.includes(",") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    str = str.replace(/"/g, '""');
    return `"${str}"`;
  }
  return str;
}

export function productsToCsv(
  products: any[],
  columns: string[] = DEFAULT_CSV_COLUMNS,
): string {
  const cols = sanitizeColumns(columns);
  const header = cols
    .map((c) => escapeCsv(CSV_COLUMNS.find((x) => x.key === c)?.label ?? c))
    .join(",");

  const rows = products.map((p) =>
    cols.map((key) => escapeCsv(columnValue(p, key))).join(","),
  );

  // No BOM: the first header must be exactly "Name" for the importer to match it.
  return [header, ...rows].join("\r\n");
}

export function generateFilename(prefix = "aliexpress_products"): string {
  const today = new Date().toISOString().slice(0, 10);
  return `${prefix}_${today}.csv`;
}

export async function createExportLog({
  userId,
  importJobId,
  filename,
  productCount,
  filePath,
  summary,
}: {
  userId: string;
  importJobId?: string;
  filename: string;
  productCount: number;
  filePath?: string;
  summary?: ExportSummary;
}) {
  const log = await prisma.exportLog.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      importJobId,
      filename,
      productCount,
      filePath,
    },
  });
  await createSystemLog({
    userId,
    level: LogLevel.INFO,
    message: `CSV exported: ${filename} (${productCount} products)`,
    source: "csv-export",
    meta: {
      filename,
      productCount,
      importJobId,
      ...(summary ? { summary } : {}),
    },
  });
  return log;
}

/* ------------------------------------------------------------------ */
/*  Full-dataset clean export (duplicate detection across all batches) */
/* ------------------------------------------------------------------ */

export type ExportSummary = {
  totalScanned: number;
  uniqueProducts: number;
  duplicatesRemoved: number;
  exportedProducts: number;
  skippedNonJpg: number;
  unverifiedIdentity: number;
  invalidUrls: number;
  fileSize?: number;
};

export type ExportStage =
  | "SCANNING"
  | "CHECKING_DUPLICATES"
  | "REMOVING_DUPLICATES"
  | "GENERATING_CSV"
  | "PREPARING_DOWNLOAD";

export const EXPORT_STAGE_LABELS: Record<ExportStage, string> = {
  SCANNING: "Scanning products...",
  CHECKING_DUPLICATES: "Checking duplicates...",
  REMOVING_DUPLICATES: "Removing duplicates...",
  GENERATING_CSV: "Generating CSV...",
  PREPARING_DOWNLOAD: "Preparing download...",
};

export type ExportProgress = {
  stage: ExportStage;
  processed: number;
  total?: number;
  percent: number;
};

export type ExportProductRow = {
  id?: string;
  productId?: string | null;
  productUrl?: string | null;
  productTitle?: string | null;
  productImage?: string | null;
  supplierProductId?: string | null;
  supplierSku?: string | null;
  supplierProductCode?: string | null;
};

export class ExportError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ExportError";
    this.status = status;
  }
}

/** Parameters that only track a click/campaign and never identify a product. */
const TRACKING_QUERY_PARAMS = new Set([
  "spm",
  "scm",
  "gclid",
  "fbclid",
  "msclkid",
  "yclid",
  "_gl",
  "_t",
  "ref",
  "ref_",
  "referrer",
  "aff_fcid",
  "aff_fcr",
  "aff_platform",
  "aff_trace_key",
  "aff_short_key",
  "terminal_id",
  "tmpr",
  "pdp_npi",
  "pdp_pi",
  "gatewayadapt",
  "utparam",
  "utparam-url",
  "sourcetype",
  "businesstype",
  "rapid",
  "tbl",
  "ck",
  "algo_pvid",
  "algo_exp_id",
  "curpageloguid",
  "btsid",
  "ws_ab_test",
  "initiative_id",
  "pvid",
  "igshid",
  "mc_cid",
  "mc_eid",
]);

function isTrackingQueryParam(key: string): boolean {
  const k = key.toLowerCase();
  return (
    TRACKING_QUERY_PARAMS.has(k) ||
    k.startsWith("utm_") ||
    k.startsWith("aff_") ||
    k.startsWith("spm") ||
    k.startsWith("scm") ||
    k.startsWith("pdp_") ||
    k.startsWith("algo_")
  );
}

const ALIEXPRESS_HOST_RE =
  /^(?:[a-z0-9-]+\.)*aliexpress\.(?:com|us|ru|com\.br|es|fr|de|it|nl|pl|tr|pt|co\.kr|com\.mx|com\.au|co\.uk)$/i;

function parseUrlInput(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.startsWith("//")) value = `https:${value}`;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    // Accept URLs stored without a protocol (e.g. "www.aliexpress.com/item/...").
    if (/^[\w.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(value)) {
      value = `https://${value}`;
    } else {
      return null;
    }
  }
  try {
    const url = new URL(value);
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

function canonicalQuery(url: URL): string {
  const entries: [string, string][] = [];
  for (const [key, value] of url.searchParams) {
    if (!isTrackingQueryParam(key)) entries.push([key, value]);
  }
  entries.sort(([aKey, aValue], [bKey, bValue]) => {
    const byKey = aKey.localeCompare(bKey);
    return byKey !== 0 ? byKey : aValue.localeCompare(bValue);
  });
  if (!entries.length) return "";
  const params = new URLSearchParams();
  for (const [key, value] of entries) params.append(key, value);
  return `?${params.toString()}`;
}

export type CanonicalUrlInfo = {
  present: boolean;
  valid: boolean;
  canonicalUrl: string | null;
  aliExpressItemId: string | null;
};

/**
 * Normalize a supplier product URL for duplicate detection.
 *
 * AliExpress item URLs (including www/m/us hosts, /item/ and /i/ paths,
 * tracking query strings, fragments and missing protocol) collapse to the
 * canonical short item URL. Other URLs lose tracking parameters, fragments,
 * default ports and trailing slashes; remaining query params are sorted.
 */
export function analyzeProductUrl(raw: unknown): CanonicalUrlInfo {
  const present =
    (typeof raw === "string" && raw.trim().length > 0) ||
    (raw != null && typeof raw !== "string" && String(raw).trim().length > 0);
  if (!present) {
    return {
      present: false,
      valid: false,
      canonicalUrl: null,
      aliExpressItemId: null,
    };
  }

  const parsed = parseUrlInput(raw);
  if (!parsed) {
    return {
      present: true,
      valid: false,
      canonicalUrl: null,
      aliExpressItemId: null,
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const aliExpress = ALIEXPRESS_HOST_RE.test(host);
  let pathname = parsed.pathname || "/";
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // keep the raw path when it contains malformed percent-encoding
  }

  if (aliExpress) {
    const itemMatch = pathname.match(
      /\/(?:item|i)\/(\d{6,})(?:\.html?)?(?:\/|$)/i,
    );
    if (itemMatch) {
      const itemId = itemMatch[1];
      return {
        present: true,
        valid: true,
        canonicalUrl: `https://www.aliexpress.com/item/${itemId}.html`,
        aliExpressItemId: itemId,
      };
    }
    const normalizedPath =
      pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
    return {
      present: true,
      valid: true,
      canonicalUrl: `https://www.aliexpress.com${normalizedPath}${canonicalQuery(parsed)}`,
      aliExpressItemId: null,
    };
  }

  const isDefaultPort =
    (parsed.protocol === "https:" && parsed.port === "443") ||
    (parsed.protocol === "http:" && parsed.port === "80");
  const port = parsed.port && !isDefaultPort ? `:${parsed.port}` : "";
  let path = pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return {
    present: true,
    valid: true,
    canonicalUrl: `https://${host}${port}${path || "/"}${canonicalQuery(parsed)}`,
    aliExpressItemId: null,
  };
}

/** Canonical URL string, or null when the value is missing/invalid. */
export function canonicalizeProductUrl(raw: unknown): string | null {
  return analyzeProductUrl(raw).canonicalUrl;
}

export type ProductIdentity = {
  key: string | null;
  keyType: "product_id" | "canonical_url" | "supplier_id" | "unverified";
  invalidUrl: boolean;
};

function firstNonEmpty(...values: unknown[]): string | null {
  for (const value of values) {
    if (value == null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return null;
}

/**
 * Identity priority:
 *   1. Original AliExpress product ID.
 *   2. Canonical AliExpress product URL (including the item id in the URL).
 *   3. Reliable supplier product identifier.
 * Titles and images are deliberately never used.
 */
export function getProductIdentity(product: any): ProductIdentity {
  const url = analyzeProductUrl(product?.productUrl);
  const invalidUrl = url.present && !url.valid;

  const rawId = firstNonEmpty(product?.productId);
  if (rawId) {
    const key = /^\d+$/.test(rawId) ? `aeid:${rawId}` : `pid:${rawId.toLowerCase()}`;
    return { key, keyType: "product_id", invalidUrl };
  }

  if (url.aliExpressItemId) {
    return {
      key: `aeid:${url.aliExpressItemId}`,
      keyType: "canonical_url",
      invalidUrl,
    };
  }
  if (url.canonicalUrl) {
    return {
      key: `url:${url.canonicalUrl}`,
      keyType: "canonical_url",
      invalidUrl,
    };
  }

  const supplierId = firstNonEmpty(
    product?.supplierProductId,
    product?.supplierSku,
    product?.supplierProductCode,
  );
  if (supplierId) {
    return {
      key: `supplier:${supplierId.toLowerCase()}`,
      keyType: "supplier_id",
      invalidUrl,
    };
  }

  return { key: null, keyType: "unverified", invalidUrl };
}

export type DedupeOutcome<T> = {
  unique: T[];
  duplicatesRemoved: number;
  unverifiedIdentity: number;
  invalidUrls: number;
};

/**
 * Keep the first record for every identity key. Records whose identity cannot
 * be verified are kept (never silently discarded) and counted separately.
 */
export function deduplicateProducts<T extends ExportProductRow>(
  products: T[],
  onProgress?: (processed: number, total: number) => void,
): DedupeOutcome<T> {
  const seen = new Set<string>();
  const isDuplicate = new Uint8Array(products.length);
  let duplicatesRemoved = 0;
  let unverifiedIdentity = 0;
  let invalidUrls = 0;

  for (let i = 0; i < products.length; i++) {
    const identity = getProductIdentity(products[i]);
    if (identity.invalidUrl) invalidUrls++;
    if (!identity.key) {
      unverifiedIdentity++;
    } else if (seen.has(identity.key)) {
      isDuplicate[i] = 1;
      duplicatesRemoved++;
    } else {
      seen.add(identity.key);
    }
    if (onProgress && ((i + 1) % 500 === 0 || i + 1 === products.length)) {
      onProgress(i + 1, products.length);
    }
  }

  const unique: T[] = [];
  for (let i = 0; i < products.length; i++) {
    if (!isDuplicate[i]) unique.push(products[i]);
  }
  return { unique, duplicatesRemoved, unverifiedIdentity, invalidUrls };
}

const EXPORT_PAGE_SIZE = 500;

/**
 * Fetch every matching product in cursor-paginated pages. Only the fields the
 * CSV exporter needs are selected (no relations, no heavy columns).
 */
export async function collectExportProducts<T = ExportProductRow>(
  where: any,
  onProgress?: (scanned: number) => void,
): Promise<T[]> {
  const rows: T[] = [];
  const seenIds = new Set<string>();
  let cursor: string | undefined;

  while (true) {
    const batch = (await prisma.product.findMany({
      where,
      orderBy: [{ importedAt: "desc" }, { id: "asc" }],
      take: EXPORT_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        productId: true,
        productUrl: true,
        productTitle: true,
        productImage: true,
      },
    })) as any[];

    if (!Array.isArray(batch) || batch.length === 0) break;

    let added = 0;
    for (const row of batch) {
      const id = row?.id != null ? String(row.id) : null;
      if (id && seenIds.has(id)) continue;
      if (id) seenIds.add(id);
      rows.push(row);
      added++;
    }
    onProgress?.(rows.length);

    if (batch.length < EXPORT_PAGE_SIZE) break;
    const lastId = batch[batch.length - 1]?.id;
    if (!lastId || String(lastId) === cursor || added === 0) break;
    cursor = String(lastId);
  }

  return rows;
}

export type CleanExportResult = {
  rows: ExportProductRow[];
  csv?: string;
  filename: string;
  columns: string[];
  summary: ExportSummary;
};

/**
 * Scan every selected product, deduplicate across all batches and generate the
 * cleaned CSV. Original database records are only read, never modified.
 */
export async function buildCleanExport({
  where,
  columns,
  generateCsv = true,
  onProgress,
}: {
  where: any;
  columns?: string[];
  generateCsv?: boolean;
  onProgress?: (progress: ExportProgress) => void;
}): Promise<CleanExportResult> {
  const selectedColumns = sanitizeColumns(columns);
  const filename = generateFilename();

  onProgress?.({
    stage: "SCANNING",
    processed: 0,
    total: undefined,
    percent: 5,
  });

  // Count is optional: used only to show real progress. Never fail export if
  // it is unavailable (e.g. mocked database or transient count error).
  let expectedTotal: number | undefined;
  try {
    const countFn = (prisma.product as any).count;
    if (typeof countFn === "function") {
      const count = await countFn.call(prisma.product, { where });
      if (typeof count === "number" && Number.isFinite(count)) {
        expectedTotal = count;
      }
    }
  } catch {
    expectedTotal = undefined;
  }

  const scanned = await collectExportProducts<ExportProductRow>(
    where,
    (scannedCount) => {
      const percent =
        expectedTotal && expectedTotal > 0 ?
          5 + Math.min(scannedCount / expectedTotal, 1) * 40
        : 15;
      onProgress?.({
        stage: "SCANNING",
        processed: scannedCount,
        total: expectedTotal,
        percent,
      });
    },
  );

  const totalScanned = scanned.length;
  onProgress?.({
    stage: "CHECKING_DUPLICATES",
    processed: 0,
    total: totalScanned,
    percent: 45,
  });

  const dedupe = deduplicateProducts(scanned, (processed, total) => {
    const percent =
      total > 0 ? 45 + (processed / total) * 25 : 70;
    onProgress?.({
      stage: "CHECKING_DUPLICATES",
      processed,
      total,
      percent,
    });
  });

  onProgress?.({
    stage: "REMOVING_DUPLICATES",
    processed: totalScanned,
    total: totalScanned,
    percent: 72,
  });

  // Existing rule: products with a non-JPG image are left out of the export.
  const { rows: exportableRows, skipped } = splitExportable(dedupe.unique);

  onProgress?.({
    stage: "REMOVING_DUPLICATES",
    processed: totalScanned,
    total: totalScanned,
    percent: 80,
  });

  let csv: string | undefined;
  let fileSize: number | undefined;
  if (generateCsv) {
    onProgress?.({
      stage: "GENERATING_CSV",
      processed: exportableRows.length,
      total: exportableRows.length,
      percent: 85,
    });
    csv = productsToCsv(exportableRows, selectedColumns);
    fileSize = Buffer.byteLength(csv, "utf8");
    onProgress?.({
      stage: "PREPARING_DOWNLOAD",
      processed: exportableRows.length,
      total: exportableRows.length,
      percent: 97,
    });
  }

  const summary: ExportSummary = {
    totalScanned,
    uniqueProducts: dedupe.unique.length,
    duplicatesRemoved: dedupe.duplicatesRemoved,
    exportedProducts: exportableRows.length,
    skippedNonJpg: skipped,
    unverifiedIdentity: dedupe.unverifiedIdentity,
    invalidUrls: dedupe.invalidUrls,
    ...(fileSize != null ? { fileSize } : {}),
  };

  return {
    rows: exportableRows,
    csv,
    filename,
    columns: selectedColumns,
    summary,
  };
}

/** Throw the same user-facing errors as the existing export for empty data. */
export function assertExportHasRows(result: CleanExportResult): void {
  if (result.summary.totalScanned === 0) {
    throw new ExportError("No products to export", 404);
  }
  if (result.summary.exportedProducts === 0) {
    throw new ExportError(
      `No exportable products: all ${result.summary.skippedNonJpg} selected product(s) have a non-JPG image.`,
      404,
    );
  }
}

export async function getExportLogs({
  userId,
  limit = 50,
  offset = 0,
}: {
  userId: string;
  limit?: number;
  offset?: number;
}) {
  const [logs, total] = await Promise.all([
    prisma.exportLog.findMany({
      where: { userId },
      orderBy: { exportedAt: "desc" },
      take: limit,
      skip: offset,
      include: { importJob: { select: { id: true, keyword: true } } },
    }),
    prisma.exportLog.count({ where: { userId } }),
  ]);
  return { logs, total };
}
