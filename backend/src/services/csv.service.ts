import { prisma } from "../lib/prisma";
import { createSystemLog } from "./logging";
import { LogLevel } from "../types";

export const CSV_COLUMNS = [
  { key: "productId", label: "Product ID" },
  { key: "productTitle", label: "Product Title" },
  { key: "productUrl", label: "Product URL" },
  { key: "productImage", label: "Product Image" },
  { key: "categoryName", label: "Category" },
  { key: "supplierPrice", label: "Supplier Price" },
  { key: "shippingPrice", label: "Shipping Price" },
  { key: "totalCost", label: "Total Cost" },
  { key: "currency", label: "Currency" },
  { key: "productRating", label: "Rating" },
  { key: "ordersCount", label: "Orders" },
  { key: "shippingType", label: "Shipping Type" },
  { key: "shippingMethod", label: "Shipping Method" },
  { key: "destinationCountry", label: "Destination Country" },
  { key: "estimatedDelivery", label: "Estimated Delivery" },
  { key: "availableStock", label: "Stock" },
  { key: "variants", label: "Variations" },
  { key: "specifications", label: "Specifications" },
  { key: "productDescription", label: "Description" },
  { key: "importedAt", label: "Import Date" },
] as const;

export type CsvColumnKey = (typeof CSV_COLUMNS)[number]["key"];

export function escapeCsv(value: any): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  // Preserve numeric price values as-is (no quotes needed unless they contain special chars)
  if (/^-?\d+(\.\d+)?$/.test(str)) return str;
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
  columns: string[] = CSV_COLUMNS.map((c) => c.key),
): string {
  const header = columns
    .map((c) => {
      const col = CSV_COLUMNS.find((x) => x.key === c);
      return escapeCsv(col?.label ?? c);
    })
    .join(",");

  const rows = products.map((p) =>
    columns
      .map((key) => {
        let val = p[key];
        if (key === "variants" || key === "specifications") {
          val =
            val == null ? ""
            : typeof val === "string" ? val
            : JSON.stringify(val);
        }
        if (key === "importedAt" && val) {
          val = new Date(val).toISOString();
        }
        return escapeCsv(val);
      })
      .join(","),
  );

  // Prepend UTF-8 BOM for Excel compatibility
  return "\uFEFF" + [header, ...rows].join("\r\n");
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
