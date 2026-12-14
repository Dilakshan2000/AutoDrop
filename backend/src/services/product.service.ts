import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { AliExpressClient } from "./aliexpress-client";
import { createSystemLog } from "./logging";
import { decrypt } from "../lib/encryption";
import {
  AliExpressProduct,
  LogLevel,
  ProductSearchFilters,
  PaginatedSearchResult,
  ImportProgress,
} from "../types";

const SHIPPING_FREE_KEYWORDS = ["free", "free shipping", "frei", "gratis"];
const SHIPPING_PAID_KEYWORDS = ["paid", "shipping fee", "shipping cost"];

/**
 * ProductService
 *
 * Orchestrates AliExpress product search with transparent post-filtering for
 * filters the API does not natively support (shipping type, rating, price,
 * orders). Handles deduplication by productId and normalized product storage.
 */
export class ProductService {
  /* ------------------------------------------------------------------ */
  /*  Search                                                            */
  /* ------------------------------------------------------------------ */

  async searchProducts(
    apiConfigId: string,
    userId: string,
    filters: ProductSearchFilters,
  ): Promise<PaginatedSearchResult & { appliedFilters: ProductSearchFilters }> {
    const client = await this.getClientForConfig(apiConfigId);

    // API-side: keyword, country, currency, page, sort
    const apiFilters: ProductSearchFilters = {
      keyword: filters.keyword,
      destinationCountry: filters.destinationCountry,
      currency: filters.currency,
      pageSize: filters.pageSize,
      pageIndex: filters.pageIndex,
      sort: filters.sort,
    };

    const result = await client.searchProducts(apiConfigId, apiFilters);

    // Local post-filtering for filters API doesn't support natively
    const filteredProducts = this.applyLocalFilters(result.products, filters);
    const filteredTotalCount = filteredProducts.length; // Note: This is page-filtered, not total

    await createSystemLog({
      userId,
      apiConfigId,
      level: LogLevel.INFO,
      message: "Product search executed",
      source: "product-service",
      meta: {
        filters,
        resultCount: filteredProducts.length,
        totalCount: result.totalCount,
      },
    });

    // Build appliedFilters reflecting all filters actually applied (API + local)
    const appliedFilters: ProductSearchFilters = {
      ...apiFilters,
      shippingType: filters.shippingType,
      minRating: filters.minRating,
      minPrice: filters.minPrice,
      maxPrice: filters.maxPrice,
      minOrders: filters.minOrders,
    };

    return {
      ...result,
      products: filteredProducts,
      // totalCount from API is pre-filter; clients should not rely on it for pagination after local filtering.
      // Keep original totalCount for reference; hasMore based on filtered page count.
      hasMore:
        filteredProducts.length >= (filters.pageSize ?? 50) && result.hasMore,
      appliedFilters,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Import                                                            */
  /* ------------------------------------------------------------------ */

  async importProducts({
    jobId,
    apiConfigId,
    userId,
    filters,
    requestedCount,
    onProgress,
    cancelSignal,
  }: {
    jobId: string;
    apiConfigId: string;
    userId: string;
    filters: ProductSearchFilters;
    requestedCount: number;
    onProgress?: (progress: ImportProgress) => void | Promise<void>;
    cancelSignal?: { cancelled: boolean };
  }): Promise<{
    imported: number;
    duplicates: number;
    failed: number;
    retrieved: number;
    processed: number;
  }> {
    const client = await this.getClientForConfig(apiConfigId);
    let imported = 0;
    let duplicates = 0;
    let failed = 0;
    let retrieved = 0;
    let processed = 0;

    const pageSize = Math.min(50, requestedCount);
    let pageIndex = 1;
    const seenIds = new Set<string>();
    const maxPages = Math.ceil(requestedCount / pageSize) + 2;

    const report = (): ImportProgress => ({
      jobId,
      status: "RUNNING",
      requestedCount,
      retrievedCount: retrieved,
      processedCount: processed,
      importedCount: imported,
      duplicateCount: duplicates,
      failedCount: failed,
    });

    try {
      while (retrieved < requestedCount && pageIndex <= maxPages) {
        if (cancelSignal?.cancelled) {
          throw new Error("Import cancelled by user");
        }

        const page = await this.fetchPageWithRetry(client, apiConfigId, {
          ...filters,
          pageSize,
          pageIndex,
          sort: "salesDesc",
        });

        if (!page.products || page.products.length === 0) break;

        // Apply local filters (shipping, rating, price, orders)
        const filteredPageProducts = this.applyLocalFilters(
          page.products,
          filters,
        );

        retrieved += filteredPageProducts.length;

        for (const product of filteredPageProducts) {
          if (cancelSignal?.cancelled) break;
          if (!product.productId) continue;

          processed++;

          // Dedup within this import batch
          if (seenIds.has(product.productId)) {
            duplicates++;
            continue;
          }
          seenIds.add(product.productId);

          // Dedup against database - SCOPED BY USER
          const existing = await prisma.product.findFirst({
            where: { productId: product.productId, importedById: userId },
          });
          if (existing) {
            // Update rather than overwrite with nulls
            await this.updateProductIfChanged(existing.id, product);
            duplicates++;
            continue;
          }

          try {
            await this.createProduct(product, userId, jobId);
            imported++;
          } catch (err) {
            failed++;
            await createSystemLog({
              userId,
              apiConfigId,
              level: LogLevel.ERROR,
              message: `Failed to import product ${product.productId}`,
              source: "import-job",
              meta: { error: String(err) },
            });
          }

          if (imported + duplicates + failed >= requestedCount) break;
        }

        try {
          await onProgress?.(report());
        } catch (e) {
          console.error("Import progress update failed:", e);
        }
        pageIndex++;

        if (!page.hasMore) break;

        // Respect rate limit between pages
        await this.sleep(400);
      }
    } catch (err: any) {
      if (err.message === "Import cancelled by user") {
        await createSystemLog({
          userId,
          apiConfigId,
          level: LogLevel.WARN,
          message: "Import cancelled by user",
          source: "import-job",
          meta: { jobId },
        });
      } else {
        await createSystemLog({
          userId,
          apiConfigId,
          level: LogLevel.ERROR,
          message: `Import job failed: ${err.message}`,
          source: "import-job",
          meta: { jobId },
        });
      }
      throw err;
    }

    await createSystemLog({
      userId,
      apiConfigId,
      level: LogLevel.INFO,
      message: "Import job completed",
      source: "import-job",
      meta: {
        jobId,
        requestedCount,
        imported,
        duplicates,
        failed,
        retrieved,
        processed,
      },
    });

    return { imported, duplicates, failed, retrieved, processed };
  }

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                           */
  /* ------------------------------------------------------------------ */

  private applyLocalFilters(
    products: AliExpressProduct[],
    filters: ProductSearchFilters,
  ): AliExpressProduct[] {
    let result = products;

    if (filters.shippingType && filters.shippingType !== "any") {
      result = result.filter((p) =>
        this.matchesShippingType(p, filters.shippingType as "free" | "paid"),
      );
    }

    if (filters.minRating != null) {
      result = result.filter(
        (p) =>
          p.productRating != null && p.productRating! >= filters.minRating!,
      );
    }

    if (filters.minPrice != null) {
      result = result.filter(
        (p) => p.supplierPrice != null && p.supplierPrice! >= filters.minPrice!,
      );
    }

    if (filters.maxPrice != null) {
      result = result.filter(
        (p) => p.supplierPrice != null && p.supplierPrice! <= filters.maxPrice!,
      );
    }

    if (filters.minOrders != null) {
      result = result.filter(
        (p) => this.ordersNumber(p.ordersCount) >= filters.minOrders!,
      );
    }

    return result;
  }

  private async getClientForConfig(
    apiConfigId: string,
  ): Promise<AliExpressClient> {
    const cfg = await prisma.apiConfig.findUnique({
      where: { id: apiConfigId },
    });
    if (!cfg) {
      throw new Error("API config not found");
    }
    const appSecret = cfg.appSecret ? decrypt(cfg.appSecret) : "";
    const appKey = cfg.appKey;
    const accessToken = cfg.accessToken ? decrypt(cfg.accessToken) : null;
    return new AliExpressClient({ appKey, appSecret, accessToken });
  }

  private async fetchPageWithRetry(
    client: AliExpressClient,
    apiConfigId: string,
    filters: ProductSearchFilters,
  ): Promise<PaginatedSearchResult> {
    let lastErr: any = null;
    for (let i = 0; i < 4; i++) {
      try {
        return await client.searchProducts(apiConfigId, filters);
      } catch (err: any) {
        lastErr = err;
        if (err?.message?.includes("access token") || err?.subCode) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
    throw lastErr;
  }

  private matchesShippingType(
    product: AliExpressProduct,
    type: "free" | "paid",
  ): boolean {
    const shipPrice = product.shippingPrice ?? 0;
    const method = (product.shippingMethod ?? "").toLowerCase();
    const text = `${product.shippingType ?? ""} ${method}`.toLowerCase();
    const isFree =
      shipPrice === 0 ||
      SHIPPING_FREE_KEYWORDS.some((k) => text.includes(k)) ||
      method.includes("free shipping") ||
      method.includes("cainiao") ||
      method.includes("aliExpress standard");
    if (type === "free") return isFree;
    return !isFree;
  }

  private ordersNumber(orders?: string | null): number {
    if (!orders) return 0;
    const m = orders.match(/[\d,]+/);
    if (!m) return 0;
    return parseInt(m[0].replace(/,/g, ""), 10) || 0;
  }

  private async createProduct(
    product: AliExpressProduct,
    userId: string,
    jobId?: string,
  ) {
    return await prisma.product.create({
      data: {
        id: crypto.randomUUID(),
        productId: product.productId,
        productTitle: product.productTitle,
        productUrl: product.productUrl,
        productImage: product.productImage,
        categoryId: product.categoryId,
        categoryName: product.categoryName,
        supplierPrice:
          product.supplierPrice != null ? product.supplierPrice : null,
        shippingPrice:
          product.shippingPrice != null ? product.shippingPrice : null,
        totalCost: product.totalCost != null ? product.totalCost : null,
        currency: product.currency ?? undefined,
        productRating:
          product.productRating != null ? product.productRating : null,
        ordersCount: product.ordersCount ?? undefined,
        shippingType: product.shippingType,
        shippingMethod: product.shippingMethod,
        destinationCountry: product.destinationCountry,
        estimatedDelivery: product.estimatedDelivery,
        availableStock:
          product.availableStock != null ? product.availableStock : null,
        // variants/specifications are String (TEXT) columns -> store as JSON text.
        variants: this.toJsonText(product.variants),
        specifications: this.toJsonText(product.specifications),
        productDescription: product.productDescription,
        importedById: userId,
        importJobId: jobId,
      },
    });
  }

  private async updateProductIfChanged(
    existingId: string,
    product: AliExpressProduct,
  ) {
    // Only update fields that are present (non-null) in the new data
    const data: any = {};
    if (product.productTitle != null) data.productTitle = product.productTitle;
    if (product.productUrl != null) data.productUrl = product.productUrl;
    if (product.productImage != null) data.productImage = product.productImage;
    if (product.categoryName != null) data.categoryName = product.categoryName;
    if (product.supplierPrice != null)
      data.supplierPrice = product.supplierPrice;
    if (product.shippingPrice != null)
      data.shippingPrice = product.shippingPrice;
    if (product.totalCost != null) data.totalCost = product.totalCost;
    if (product.currency != null) data.currency = product.currency;
    if (product.productRating != null)
      data.productRating = product.productRating;
    if (product.ordersCount != null) data.ordersCount = product.ordersCount;
    if (product.shippingType != null) data.shippingType = product.shippingType;
    if (product.shippingMethod != null)
      data.shippingMethod = product.shippingMethod;
    if (product.destinationCountry != null)
      data.destinationCountry = product.destinationCountry;
    if (product.estimatedDelivery != null)
      data.estimatedDelivery = product.estimatedDelivery;
    if (product.availableStock != null)
      data.availableStock = product.availableStock;
    if (product.productDescription != null)
      data.productDescription = product.productDescription;

    if (Object.keys(data).length > 0) {
      data.updatedAt = new Date();
      await prisma.product.update({ where: { id: existingId }, data });
    }
  }

  private toJsonText(value: unknown): string | null {
    if (value == null || value === "") return null;
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value);
    } catch {
      return null;
    }
  }

  private sleep(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
  }
}
