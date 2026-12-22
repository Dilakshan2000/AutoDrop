import { Request, Response } from "express";
import crypto from "crypto";
import { findDuplicateIds, groupKey } from "../services/dedupe";
import { ProductService } from "../services/product.service";
import { createSystemLog } from "../services/logging";
import { prisma } from "../lib/prisma";
import { LogLevel } from "../types";
import { getSavedDestinationCountry } from "../services/destination-country";
import {
  productsToCsv,
  createExportLog,
  buildCleanExport,
  assertExportHasRows,
  ExportError,
  type ExportSummary,
} from "../services/csv.service";
import {
  createExportJob,
  getExportJob,
  getExportJobDownload,
} from "../services/export-jobs.service";

const productService = new ProductService();

export async function searchProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config)
    return res.status(400).json({ error: "No API configuration found" });

  const {
    keyword,
    categoryId,
    categoryName,
    shippingType,
    minRating,
    minPrice,
    maxPrice,
    minOrders,
    destinationCountry,
    currency,
    pageSize,
    pageIndex,
    sort,
    excludeKeywords,
    strictMatch,
  } = req.body as any;

  const filters: any = {};
  if (keyword) filters.keyword = keyword;
  if (categoryId) filters.categoryId = categoryId;
  if (categoryName) filters.categoryName = categoryName;
  if (shippingType) filters.shippingType = shippingType;
  if (minRating != null) filters.minRating = Number(minRating);
  if (minPrice != null) filters.minPrice = Number(minPrice);
  if (maxPrice != null) filters.maxPrice = Number(maxPrice);
  if (minOrders != null) filters.minOrders = Number(minOrders);
  if (destinationCountry) filters.destinationCountry = destinationCountry;
  if (currency) filters.currency = currency;
  if (pageSize) filters.pageSize = Math.min(Number(pageSize), 100);
  if (pageIndex) filters.pageIndex = Math.max(Number(pageIndex), 1);
  if (sort) filters.sort = sort;
  applyMatchOptions(filters, excludeKeywords, strictMatch);

  try {
    const result = await productService.searchProducts(
      config.id,
      userId,
      filters,
    );
    return res.json(result);
  } catch (err: any) {
    await createSystemLog({
      userId,
      apiConfigId: config.id,
      level: LogLevel.ERROR,
      message: `Product search failed: ${err.message}`,
      source: "product-service",
      meta: { filters },
    });
    return res.status(500).json({ error: err.message });
  }
}

function applyMatchOptions(
  filters: any,
  excludeKeywords: unknown,
  strictMatch: unknown,
) {
  const list =
    Array.isArray(excludeKeywords) ? excludeKeywords
    : typeof excludeKeywords === "string" ? excludeKeywords.split(",")
    : [];
  const cleaned = list.map((w) => String(w).trim()).filter(Boolean);
  if (cleaned.length) filters.excludeKeywords = cleaned;
  if (strictMatch === false || strictMatch === "false")
    filters.strictMatch = false;
}

// One running import per user: two parallel imports of the same keyword are the
// main source of duplicate rows. Checked + set synchronously, so it cannot race.
const runningImportUsers = new Set<string>();

export async function importProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const config = await prisma.apiConfig.findFirst({ where: { userId } });
  if (!config)
    return res.status(400).json({ error: "No API configuration found" });

  const {
    keyword,
    categoryId,
    categoryName,
    shippingType,
    minRating,
    minPrice,
    maxPrice,
    minOrders,
    destinationCountry,
    currency,
    requestedCount = 100,
    sort,
    excludeKeywords,
    strictMatch,
  } = req.body as any;

  const filters: any = {};
  if (keyword) filters.keyword = keyword;
  if (categoryId) filters.categoryId = categoryId;
  if (categoryName) filters.categoryName = categoryName;
  if (shippingType) filters.shippingType = shippingType;
  if (minRating != null) filters.minRating = Number(minRating);
  if (minPrice != null) filters.minPrice = Number(minPrice);
  if (maxPrice != null) filters.maxPrice = Number(maxPrice);
  if (minOrders != null) filters.minOrders = Number(minOrders);
  if (destinationCountry) filters.destinationCountry = destinationCountry;
  if (currency) filters.currency = currency;
  if (sort) filters.sort = sort;
  applyMatchOptions(filters, excludeKeywords, strictMatch);

  // Destination country comes from the user's saved importer setting
  // (defaults to United Kingdom when none was saved). Never trust a
  // request-supplied destination to override the saved selection.
  const destination = await getSavedDestinationCountry(userId);
  filters.destinationCountry = destination.code;

  const count = Math.min(Math.max(Number(requestedCount) || 20, 1), 100);

  if (runningImportUsers.has(userId)) {
    const active = await prisma.importJob.findFirst({
      where: { userId, status: { in: ["PENDING", "RUNNING"] } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return res.status(409).json({
      error:
        "An import is already running. Wait for it to finish or cancel it first.",
      jobId: active?.id,
    });
  }
  runningImportUsers.add(userId);

  // Create import job
  let job;
  try {
    job = await prisma.importJob.create({
      data: {
        id: crypto.randomUUID(),
        userId,
        apiConfigId: config.id,
        keyword: filters.keyword,
        categoryId: filters.categoryId,
        categoryName: filters.categoryName,
        destinationCountry: destination.code,
        requestedCount: count,
        // ImportJob.filters is a String column; Prisma rejects a raw object (500).
        filters: JSON.stringify(filters),
        status: "PENDING",
      },
    });
  } catch (err) {
    runningImportUsers.delete(userId);
    throw err;
  }

  // Kick off import in background (async)
  // In production, use a job queue (BullMQ/Redis). Here we run inline but async.
  res.json({ jobId: job.id, status: "STARTED" });

  // Background processing
  (async () => {
    const cancelSignal = { cancelled: false };
    try {
      await prisma.importJob.update({
        where: { id: job.id },
        data: { status: "RUNNING", startedAt: new Date() },
      });

      const result = await productService.importProducts({
        jobId: job.id,
        apiConfigId: config.id,
        userId,
        filters,
        requestedCount: count,
        onProgress: async (p) => {
          await prisma.importJob.update({
            where: { id: job.id },
            data: {
              retrievedCount: p.retrievedCount,
              processedCount: p.processedCount,
              importedCount: p.importedCount,
              duplicateCount: p.duplicateCount,
              failedCount: p.failedCount,
              checkedCount: p.checkedCount,
              availableCount: p.availableCount,
              unavailableCount: p.unavailableCount,
              unverifiedCount: p.unverifiedCount,
              skippedCount: p.skippedCount,
              ...(p.destinationCountry ?
                { destinationCountry: p.destinationCountry }
              : {}),
            },
          });
        },
        cancelSignal,
      });

      // A user cancel is already stored as CANCELLED - keep it, just save the counts.
      await prisma.importJob.update({
        where: { id: job.id },
        data: {
          ...(result.cancelled ? {} : { status: "COMPLETED" }),
          completedAt: new Date(),
          importedCount: result.imported,
          duplicateCount: result.duplicates,
          failedCount: result.failed,
          retrievedCount: result.retrieved,
          processedCount: result.processed,
          checkedCount: result.checked,
          availableCount: result.available,
          unavailableCount: result.unavailable,
          unverifiedCount: result.unverified,
          skippedCount: result.skipped,
          destinationCountry: result.destinationCountry,
          // Human-readable reason when fewer products than requested were imported
          errorMessage: result.note ?? null,
        },
      });
    } catch (err: any) {
      await prisma.importJob
        .update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            completedAt: new Date(),
            errorMessage: String(err?.message ?? err).slice(0, 500),
          },
        })
        .catch((e) => console.error("Could not mark import job as failed:", e));
    }
  })()
    .catch((err) => {
      // Background work must never become an unhandled rejection.
      console.error("Import job background task failed:", err);
    })
    .finally(() => runningImportUsers.delete(userId));
}

export async function getImportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { id } = req.params;
  // ?lite=1 -> counters only (used for real-time progress polling)
  const lite = req.query.lite === "1" || req.query.lite === "true";
  const job = await prisma.importJob.findFirst({
    where: { id, userId },
    ...(lite ? {} : { include: { products: true } }),
  });
  if (!job) return res.status(404).json({ error: "Import job not found" });
  return res.json(job);
}

export async function listImportJobs(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { limit = 20, offset = 0 } = req.query as any;
  const [rows, total] = await Promise.all([
    prisma.importJob.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(Number(limit) || 20, 1), 200),
      skip: Math.max(Number(offset) || 0, 0),
      include: { _count: { select: { products: true } } },
    }),
    prisma.importJob.count({ where: { userId } }),
  ]);
  // productCount = products really stored for this batch (what an export would contain)
  const jobs = rows.map(({ _count, ...job }) => ({
    ...job,
    productCount: _count.products,
  }));
  return res.json({ jobs, total });
}

/**
 * Delete whole batches: every product imported by the batch AND the batch itself.
 * Running batches must be cancelled first.
 */
async function deleteBatches(userId: string, ids: string[]) {
  const jobs = await prisma.importJob.findMany({
    where: { id: { in: ids }, userId },
    select: { id: true, status: true },
  });
  const deletable = jobs
    .filter((j) => !["PENDING", "RUNNING"].includes(j.status))
    .map((j) => j.id);
  const skipped = jobs.length - deletable.length;
  if (!deletable.length) return { deletedJobs: 0, deletedProducts: 0, skipped };

  // Products first: the schema would only detach them (SetNull) and leave orphans behind.
  const [prods, delJobs] = await prisma.$transaction([
    prisma.product.deleteMany({
      where: { importJobId: { in: deletable }, importedById: userId },
    }),
    prisma.importJob.deleteMany({ where: { id: { in: deletable }, userId } }),
  ]);
  return { deletedJobs: delJobs.count, deletedProducts: prods.count, skipped };
}

export async function deleteImportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const result = await deleteBatches(userId, [String(req.params.id)]);
  if (result.deletedJobs === 0) {
    return res.status(result.skipped ? 409 : 404).json({
      error:
        result.skipped ?
          "This batch is still running. Cancel it first."
        : "Batch not found",
    });
  }
  return res.json({ ok: true, ...result });
}

export async function deleteImportJobs(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { ids } = req.body as { ids?: string[] };
  if (!Array.isArray(ids) || !ids.length) {
    return res
      .status(400)
      .json({ error: "Select at least one batch to delete" });
  }
  const result = await deleteBatches(userId, ids.map(String));
  return res.json({ ok: true, ...result });
}

/** Shared by preview + export. importJobIds = the batches picked in the CSV Exports page. */
function buildExportWhere(
  userId: string,
  body: any,
): { where?: any; error?: string } {
  const { ids, importJobId, importJobIds } = body ?? {};
  const where: any = { importedById: userId };
  if (importJobIds !== undefined) {
    // An explicit empty selection must never fall back to "export everything".
    if (!Array.isArray(importJobIds) || importJobIds.length === 0) {
      return { error: "Select at least one batch to export" };
    }
    where.importJobId = { in: importJobIds.map(String) };
  } else if (importJobId) {
    where.importJobId = String(importJobId);
  }
  if (Array.isArray(ids) && ids.length) where.id = { in: ids };
  return { where };
}

export async function cancelImportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { id } = req.params;
  const job = await prisma.importJob.findFirst({ where: { id, userId } });
  if (!job) return res.status(404).json({ error: "Import job not found" });
  if (job.status !== "PENDING" && job.status !== "RUNNING") {
    return res.status(400).json({ error: "Job cannot be cancelled" });
  }
  await prisma.importJob.update({
    where: { id },
    data: { status: "CANCELLED", completedAt: new Date() },
  });
  return res.json({ ok: true });
}

export async function getProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const {
    page = 1,
    pageSize = 50,
    sortBy = "importedAt",
    sortOrder = "desc",
    search,
    category,
    onlyImported,
    importJobId,
  } = req.query as any;

  const where: any = { importedById: userId };
  if (importJobId) where.importJobId = importJobId;
  if (search) {
    where.OR = [
      { productTitle: { contains: search } },
      { productId: { contains: search } },
    ];
  }
  if (category) where.categoryName = category;

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      take: Math.min(Number(pageSize), 200),
      skip: (Number(page) - 1) * Number(pageSize),
    }),
    prisma.product.count({ where }),
  ]);
  return res.json({
    products,
    total,
    page: Number(page),
    pageSize: Number(pageSize),
  });
}

export async function getProduct(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { id } = req.params;
  const product = await prisma.product.findFirst({
    where: { id, importedById: userId },
  });
  if (!product) return res.status(404).json({ error: "Product not found" });
  return res.json(product);
}

export async function deleteProduct(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { id } = req.params;
  await prisma.product.deleteMany({ where: { id, importedById: userId } });
  return res.json({ ok: true });
}

export async function deleteProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { ids } = req.body as { ids: string[] };
  if (!ids || !ids.length)
    return res.status(400).json({ error: "No product IDs provided" });
  const result = await prisma.product.deleteMany({
    where: { id: { in: ids }, importedById: userId },
  });
  return res.json({ deleted: result.count });
}

function setExportSummaryHeaders(
  res: Response,
  filename: string,
  summary: ExportSummary,
) {
  res.setHeader("X-Export-Filename", filename);
  res.setHeader("X-Export-Total-Scanned", String(summary.totalScanned));
  res.setHeader("X-Export-Unique-Products", String(summary.uniqueProducts));
  res.setHeader("X-Export-Duplicates-Removed", String(summary.duplicatesRemoved));
  res.setHeader("X-Export-Exported-Products", String(summary.exportedProducts));
  res.setHeader("X-Export-Skipped-Non-Jpg", String(summary.skippedNonJpg));
  res.setHeader("X-Export-Unverified-Identity", String(summary.unverifiedIdentity));
  res.setHeader("X-Export-Invalid-Urls", String(summary.invalidUrls));
  res.setHeader("X-Export-File-Size", String(summary.fileSize ?? 0));
  // Backwards-compatible header used by earlier clients.
  res.setHeader("X-Skipped-Products", String(summary.skippedNonJpg));
}

export async function exportProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const { columns, importJobId, importJobIds } = req.body as {
    columns?: string[];
    importJobId?: string;
    importJobIds?: string[];
  };
  const built = buildExportWhere(userId, req.body);
  if (built.error) return res.status(400).json({ error: built.error });
  const singleJobId =
    Array.isArray(importJobIds) && importJobIds.length === 1 ?
      String(importJobIds[0])
    : importJobId;

  try {
    const result = await buildCleanExport({
      where: built.where,
      columns,
      generateCsv: true,
    });
    assertExportHasRows(result);
    const csv = result.csv!;

    // Save export log with the final cleaned count.
    await createExportLog({
      userId,
      importJobId: singleJobId,
      filename: result.filename,
      productCount: result.summary.exportedProducts,
      filePath: "", // In production, store file and record path
      summary: result.summary,
    });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`,
    );
    setExportSummaryHeaders(res, result.filename, result.summary);
    return res.send(csv);
  } catch (err: any) {
    const status = err instanceof ExportError ? err.status : 500;
    return res
      .status(status)
      .json({ error: err?.message ?? "CSV export failed" });
  }
}

export async function previewExport(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const { columns } = req.body as { columns?: string[] };
  const built = buildExportWhere(userId, req.body);
  if (built.error) return res.status(400).json({ error: built.error });

  try {
    // Preview runs the same full-dataset scan + dedupe as the real export so
    // its counts and rows match what will be downloaded.
    const result = await buildCleanExport({
      where: built.where,
      columns,
      generateCsv: false,
    });

    const csv = productsToCsv(result.rows.slice(0, 10), result.columns);
    return res.json({
      preview: csv,
      columns: result.columns,
      totalProducts: result.summary.exportedProducts,
      skipped: result.summary.skippedNonJpg,
      summary: result.summary,
    });
  } catch (err: any) {
    const status = err instanceof ExportError ? err.status : 500;
    return res
      .status(status)
      .json({ error: err?.message ?? "CSV preview failed" });
  }
}

export async function createCleanExportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const built = buildExportWhere(userId, req.body);
  if (built.error) return res.status(400).json({ error: built.error });

  const { columns, importJobId, importJobIds } = (req.body ?? {}) as {
    columns?: string[];
    importJobId?: string;
    importJobIds?: string[];
  };
  const singleJobId =
    Array.isArray(importJobIds) && importJobIds.length === 1 ?
      String(importJobIds[0])
    : importJobId;

  const { jobId } = createExportJob({
    userId,
    where: built.where,
    columns,
    importJobId: singleJobId,
  });
  return res.status(202).json({ jobId, status: "PENDING" });
}

export async function getCleanExportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const job = getExportJob(userId, String(req.params.id));
  if (!job) {
    return res
      .status(404)
      .json({ error: "Export job not found or expired" });
  }
  return res.json(job);
}

export async function downloadCleanExportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const download = getExportJobDownload(userId, String(req.params.id));
  if (download.status === "not_found") {
    return res
      .status(404)
      .json({ error: "Export job not found or expired" });
  }
  if (download.status === "processing") {
    return res.status(409).json({ error: "Export is still processing" });
  }
  if (download.status === "failed") {
    return res.status(400).json({ error: download.error });
  }

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${download.filename}"`,
  );
  setExportSummaryHeaders(res, download.filename, download.summary);
  return res.send(download.csv);
}

export async function getExportLogs(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { limit = 50, offset = 0 } = req.query as any;
  const { getExportLogs } = await import("../services/csv.service");
  const result = await getExportLogs({
    userId,
    limit: Number(limit),
    offset: Number(offset),
  });
  return res.json(result);
}

export async function getCategories(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const categories = await prisma.category.findMany({
    orderBy: { categoryName: "asc" },
    where: { isLeaf: true },
  });
  return res.json(categories);
}

export async function getDashboardStats(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const [
    totalProducts,
    totalImported,
    totalExported,
    freeShippingProducts,
    avgRating,
    avgPrice,
    successfulApiRequests,
    failedApiRequests,
    recentImports,
    ratingDistribution,
  ] = await Promise.all([
    prisma.product.count({ where: { importedById: userId } }),
    prisma.importJob.aggregate({
      where: { userId, status: "COMPLETED" },
      _sum: { importedCount: true },
    }),
    prisma.exportLog.aggregate({
      where: { userId },
      _sum: { productCount: true },
    }),
    prisma.product.count({
      where: {
        importedById: userId,
        OR: [
          { shippingPrice: { equals: 0 } },
          { shippingType: { contains: "free" } },
          { shippingMethod: { contains: "free" } },
        ],
      },
    }),
    prisma.product.aggregate({
      where: { importedById: userId, productRating: { not: null } },
      _avg: { productRating: true },
    }),
    prisma.product.aggregate({
      where: { importedById: userId, supplierPrice: { not: null } },
      _avg: { supplierPrice: true },
    }),
    prisma.systemLog.count({
      where: { userId, source: "api-client", level: "INFO" },
    }),
    prisma.systemLog.count({
      where: { userId, source: "api-client", level: "ERROR" },
    }),
    prisma.importJob.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        keyword: true,
        categoryName: true,
        importedCount: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.product.groupBy({
      by: ["productRating"],
      where: { importedById: userId, productRating: { not: null } },
      _count: { productRating: true },
    }),
  ]);

  return res.json({
    stats: {
      totalProducts,
      totalImported: totalImported._sum.importedCount ?? 0,
      totalExported: totalExported._sum.productCount ?? 0,
      freeShippingProducts,
      // Prisma Decimal serializes to a string in JSON; the dashboard needs numbers.
      avgRating: Number(avgRating._avg.productRating ?? 0) || 0,
      avgPrice: Number(avgPrice._avg.supplierPrice ?? 0) || 0,
      successfulApiRequests,
      failedApiRequests,
    },
    recentImports,
    ratingDistribution: ratingDistribution.map((r) => ({
      rating: Math.round(Number(r.productRating) * 10) / 10,
      count: r._count.productRating,
    })),
  });
}

/**
 * Remove duplicate products inside each category (same photo, same or near-same title under different item ids).
 * The OLDEST copy is kept. POST body { dryRun: true } only counts them.
 */
export async function removeDuplicateProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { dryRun } = req.body as { dryRun?: boolean };

  const rows = await prisma.product.findMany({
    where: { importedById: userId },
    orderBy: { importedAt: "asc" },
    select: {
      id: true,
      productId: true,
      productTitle: true,
      productImage: true,
      importJob: { select: { keyword: true, categoryId: true } },
    },
  });
  // Unique per category: the oldest copy inside each category stays
  const dupes = findDuplicateIds(
    rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      productTitle: r.productTitle,
      productImage: r.productImage,
      group: groupKey(r.importJob?.keyword, r.importJob?.categoryId),
    })),
  );
  if (dryRun || dupes.length === 0)
    return res.json({ duplicates: dupes.length, deleted: 0 });

  const del = await prisma.product.deleteMany({
    where: { id: { in: dupes }, importedById: userId },
  });
  return res.json({ duplicates: dupes.length, deleted: del.count });
}
