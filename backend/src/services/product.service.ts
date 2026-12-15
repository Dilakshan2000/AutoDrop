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
    cancelled: boolean;
    note?: string;
  }> {
    const client = await this.getClientForConfig(apiConfigId);
    let imported = 0;
    let duplicates = 0;
    let failed = 0;
    let retrieved = 0; // raw products returned by AliExpress
    let processed = 0; // products that passed the filters
    let cancelled = false;
    let emptyReason: string | null = null;
    const dropped = { shipping: 0, rating: 0, price: 0, orders: 0 };

    // Fetch full pages: filters can drop many items, so allow extra pages.
    const pageSize = Math.min(50, Math.max(requestedCount, 10));
    const maxPages = Math.min(Math.ceil(requestedCount / pageSize) + 8, 20);
    let pageIndex = 1;
    const seenIds = new Set<string>();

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

    // Cancel button runs in another request, so check the job row itself.
    const isCancelled = async (): Promise<boolean> => {
      if (cancelSignal?.cancelled) return true;
      const j = await prisma.importJob.findUnique({
        where: { id: jobId },
        select: { status: true },
      });
      return j?.status === "CANCELLED";
    };

    try {
      while (imported < requestedCount && pageIndex <= maxPages) {
        if (await isCancelled()) {
          cancelled = true;
          break;
        }

        const page = (await this.fetchPageWithRetry(client, apiConfigId, {
          ...filters,
          pageSize,
          pageIndex,
          sort: "salesDesc",
        })) as PaginatedSearchResult & { debug?: string };

        if (!page.products || page.products.length === 0) {
          if (pageIndex === 1) {
            emptyReason =
              "AliExpress returned no products for this keyword and destination country. " +
              "Try a broader keyword or check the System Logs for the raw API response.";
            await createSystemLog({
              userId,
              apiConfigId,
              level: LogLevel.WARN,
              message: "AliExpress search returned 0 products",
              source: "import-job",
              meta: {
                jobId,
                keyword: filters.keyword,
                rawResponse: page.debug ?? null,
              },
            });
          }
          break;
        }

        retrieved += page.products.length;

        // Local filters (shipping, rating, price, orders) with per-filter stats
        const { kept, dropped: d } = this.filterWithStats(
          page.products,
          filters,
        );
        dropped.shipping += d.shipping;
        dropped.rating += d.rating;
        dropped.price += d.price;
        dropped.orders += d.orders;

        for (const product of kept) {
          if (imported >= requestedCount) break;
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
      await createSystemLog({
        userId,
        apiConfigId,
        level: LogLevel.ERROR,
        message: `Import job failed: ${err.message}`,
        source: "import-job",
        meta: { jobId },
      });
      throw err;
    }

    // Explain every "0 imported" result instead of silently completing.
    let note: string | undefined;
    if (!cancelled && imported < requestedCount) {
      if (retrieved === 0) {
        note = emptyReason ?? "AliExpress returned no products.";
      } else if (processed === 0) {
        const parts = [
          dropped.shipping ? `${dropped.shipping} by shipping type` : "",
          dropped.rating ? `${dropped.rating} by rating` : "",
          dropped.price ? `${dropped.price} by price` : "",
          dropped.orders ? `${dropped.orders} by orders` : "",
        ].filter(Boolean);
        note = `AliExpress returned ${retrieved} products but all were removed by your filters (${parts.join(", ")}). Loosen the filters and try again.`;
      } else if (imported === 0 && failed === 0) {
        note = `All ${duplicates} matching products were already imported earlier.`;
      } else if (failed > 0) {
        note = `${failed} product(s) failed to save. See System Logs for details.`;
      } else if (imported > 0) {
        note = `Only ${imported} new product(s) were found for the requested ${requestedCount}.`;
      }
    }

    await createSystemLog({
      userId,
      apiConfigId,
      level: cancelled ? LogLevel.WARN : LogLevel.INFO,
      message: cancelled ? "Import cancelled by user" : "Import job completed",
      source: "import-job",
      meta: {
        jobId,
        requestedCount,
        imported,
        duplicates,
        failed,
        retrieved,
        processed,
        dropped,
        note: note ?? null,
      },
    });

    return {
      imported,
      duplicates,
      failed,
      retrieved,
      processed,
      cancelled,
      note,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                           */
  /* ------------------------------------------------------------------ */

  private applyLocalFilters(
    products: AliExpressProduct[],
    filters: ProductSearchFilters,
  ): AliExpressProduct[] {
    return this.filterWithStats(products, filters).kept;
  }

  /**
   * Local filters for what the search API cannot filter natively.
   * A value AliExpress did not supply (unknown rating / orders / shipping)
   * is NOT treated as a failure - otherwise one missing field silently
   * removes every product and the import ends with 0 results.
   */
  private filterWithStats(
    products: AliExpressProduct[],
    filters: ProductSearchFilters,
  ): {
    kept: AliExpressProduct[];
    dropped: {
      shipping: number;
      rating: number;
      price: number;
      orders: number;
    };
  } {
    const dropped = { shipping: 0, rating: 0, price: 0, orders: 0 };
    const kept: AliExpressProduct[] = [];

    for (const p of products) {
      if (filters.shippingType && filters.shippingType !== "any") {
        const unknown =
          p.shippingPrice == null && !p.shippingType && !p.shippingMethod;
        if (
          !unknown &&
          !this.matchesShippingType(p, filters.shippingType as "free" | "paid")
        ) {
          dropped.shipping++;
          continue;
        }
      }
      if (
        filters.minRating != null &&
        p.productRating != null &&
        p.productRating < filters.minRating
      ) {
        dropped.rating++;
        continue;
      }
      if (
        (filters.minPrice != null &&
          (p.supplierPrice == null || p.supplierPrice < filters.minPrice)) ||
        (filters.maxPrice != null &&
          (p.supplierPrice == null || p.supplierPrice > filters.maxPrice))
      ) {
        dropped.price++;
        continue;
      }
      if (
        filters.minOrders != null &&
        p.ordersCount != null &&
        this.ordersNumber(p.ordersCount) < filters.minOrders
      ) {
        dropped.orders++;
        continue;
      }
      kept.push(p);
    }
    return { kept, dropped };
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
    for (let i = 0; i < 3; i++) {
      try {
        return await client.searchProducts(apiConfigId, filters);
      } catch (err: any) {
        lastErr = err;
        const status = err?.status as number | undefined;
        const transient =
          status === 429 ||
          (status != null && status >= 500) ||
          (status == null &&
            !err?.code &&
            !err?.subCode &&
            !/access token|keyword|required/i.test(err?.message ?? ""));
        if (!transient) throw err; // bad params / auth / permissions: fail fast with the real message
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
    const m = String(orders)
      .replace(/,/g, "")
      .match(/(\d+(?:\.\d+)?)\s*([kKmM万])?/);
    if (!m) return 0;
    const n = parseFloat(m[1]);
    const unit = (m[2] ?? "").toLowerCase();
    const mult =
      unit === "k" ? 1_000
      : unit === "m" ? 1_000_000
      : m[2] === "万" ? 10_000
      : 1;
    return Math.round(n * mult) || 0;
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
