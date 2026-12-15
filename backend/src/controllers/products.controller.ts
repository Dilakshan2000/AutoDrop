import { Request, Response } from "express";
import crypto from "crypto";
import { ProductService } from "../services/product.service";
import { createSystemLog } from "../services/logging";
import { prisma } from "../lib/prisma";
import { LogLevel } from "../types";
import {
  sanitizeColumns,
  productsToCsv,
  generateFilename,
  createExportLog,
} from "../services/csv.service";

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

  const count = Math.min(Math.max(Number(requestedCount) || 20, 1), 100);

  // Create import job
  const job = await prisma.importJob.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      apiConfigId: config.id,
      keyword: filters.keyword,
      categoryId: filters.categoryId,
      categoryName: filters.categoryName,
      requestedCount: count,
      // ImportJob.filters is a String column; Prisma rejects a raw object (500).
      filters: JSON.stringify(filters),
      status: "PENDING",
    },
  });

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
  })().catch((err) => {
    // Background work must never become an unhandled rejection.
    console.error("Import job background task failed:", err);
  });
}

export async function getImportJob(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { id } = req.params;
  const job = await prisma.importJob.findFirst({
    where: { id, userId },
    include: { products: true },
  });
  if (!job) return res.status(404).json({ error: "Import job not found" });
  return res.json(job);
}

export async function listImportJobs(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const { limit = 20, offset = 0 } = req.query as any;
  const [jobs, total] = await Promise.all([
    prisma.importJob.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: Number(limit),
      skip: Number(offset),
    }),
    prisma.importJob.count({ where: { userId } }),
  ]);
  return res.json({ jobs, total });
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

export async function exportProducts(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const { ids, importJobId, columns } = req.body as {
    ids?: string[];
    importJobId?: string;
    columns?: string[];
  };

  const where: any = { importedById: userId };
  if (importJobId) where.importJobId = importJobId;
  if (ids && ids.length) where.id = { in: ids };

  const products = await prisma.product.findMany({
    where,
    orderBy: { importedAt: "desc" },
  });

  if (!products.length)
    return res.status(404).json({ error: "No products to export" });

  const selectedColumns = sanitizeColumns(columns);

  const csv = productsToCsv(products, selectedColumns);
  const filename = generateFilename();

  // Save export log
  await createExportLog({
    userId,
    importJobId,
    filename,
    productCount: products.length,
    filePath: "", // In production, store file and record path
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return res.send(csv);
}

export async function previewExport(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const { ids, importJobId, columns } = req.body as {
    ids?: string[];
    importJobId?: string;
    columns?: string[];
  };

  const where: any = { importedById: userId };
  if (importJobId) where.importJobId = importJobId;
  if (ids && ids.length) where.id = { in: ids };

  const products = await prisma.product.findMany({
    where,
    orderBy: { importedAt: "desc" },
    take: 10, // Preview first 10
  });

  const selectedColumns = sanitizeColumns(columns);

  const csv = productsToCsv(products, selectedColumns);
  return res.json({
    preview: csv,
    columns: selectedColumns,
    totalProducts: await prisma.product.count({ where }),
  });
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
