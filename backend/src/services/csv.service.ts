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
}: {
  userId: string;
  importJobId?: string;
  filename: string;
  productCount: number;
  filePath?: string;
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
    meta: { filename, productCount, importJobId },
  });
  return log;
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
