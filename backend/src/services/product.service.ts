import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { AliExpressClient } from "./aliexpress-client";
import { createSystemLog } from "./logging";
import { buildRelevanceMatcher } from "./relevance";
import { DuplicateIndex, groupKey } from "./dedupe";
import { decrypt } from "../lib/encryption";
import { getSavedDestinationCountry } from "./destination-country";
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
    destinationCountry: string;
    destinationCountryName: string;
    checked: number;
    available: number;
    unavailable: number;
    unverified: number;
    skipped: number;
    note?: string;
  }> {
    const client = await this.getClientForConfig(apiConfigId);

    // The saved destination country is authoritative for import checks.
    // Defaults to United Kingdom only when the user has not saved a choice.
    const destination = await getSavedDestinationCountry(userId);
    const destinationCode = destination.code;
    const destinationName = destination.name;
    const effectiveFilters: ProductSearchFilters = {
      ...filters,
      destinationCountry: destinationCode,
    };

    let imported = 0;
    let duplicates = 0;
    let failed = 0;
    let retrieved = 0; // raw products returned by AliExpress
    let processed = 0; // products that passed the filters
    let checked = 0; // products verified with AliExpress for the destination
    let available = 0; // products confirmed available for the destination
    let unavailable = 0; // products confirmed unavailable for the destination
    let unverified = 0; // products whose availability could not be verified
    let cancelled = false;
    let emptyReason: string | null = null;
    const dropped = {
      relevance: 0,
      shipping: 0,
      rating: 0,
      price: 0,
      orders: 0,
    };

    // Big pages = fewer API calls. Relevance + filters drop many rows, so allow extra pages.
    const pageSize = Math.min(50, Math.max(requestedCount * 3, 20));
    const maxPages = Math.min(
      Math.ceil((requestedCount * 3) / pageSize) + 6,
      15,
    );
    let pageIndex = 1;
    let irrelevantStreak = 0;
    let stoppedEarly = false;
    // Everything this user already has (one query): itemId, title and photo keys.
    const known = new DuplicateIndex();
    // Uniqueness is per category: the run's category id, or else its keyword.
    const runGroup = groupKey(filters.keyword, filters.categoryId);
    const existingRows = await prisma.product.findMany({
      where: { importedById: userId },
      select: {
        id: true,
        productId: true,
        productTitle: true,
        productImage: true,
        importJob: { select: { keyword: true, categoryId: true } },
      },
    });
    for (const r of existingRows) {
      known.add(
        r,
        groupKey(r.importJob?.keyword, r.importJob?.categoryId),
        r.id,
      );
    }

    const report = (): ImportProgress => ({
      jobId,
      status: "RUNNING",
      requestedCount,
      retrievedCount: retrieved,
      processedCount: processed,
      importedCount: imported,
      duplicateCount: duplicates,
      failedCount: failed,
      destinationCountry: destinationCode,
      destinationCountryName: destinationName,
      checkedCount: checked,
      availableCount: available,
      unavailableCount: unavailable,
      unverifiedCount: unverified,
      skippedCount: unavailable + unverified,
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

    const emit = async () => {
      try {
        await onProgress?.(report());
      } catch (e) {
        console.error("Import progress update failed:", e);
      }
    };

    try {
      while (imported < requestedCount && pageIndex <= maxPages) {
        if (await isCancelled()) {
          cancelled = true;
          break;
        }

        // Default sort = AliExpress "best match". Sorting by orders pushes popular but
        // unrelated products (e.g. smart watches for "phone case") to the top.
        const page = (await this.fetchPageWithRetry(client, apiConfigId, {
          ...effectiveFilters,
          pageSize,
          pageIndex,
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

        const {
          kept,
          relevantCount,
          dropped: d,
        } = this.filterWithStats(page.products, effectiveFilters);
        dropped.relevance += d.relevance;
        dropped.shipping += d.shipping;
        dropped.rating += d.rating;
        dropped.price += d.price;
        dropped.orders += d.orders;

        // Show "searching" progress right after each page is fetched
        await emit();

        // Dedup + destination availability verification.
        // Only products that would otherwise be imported are checked with
        // aliexpress.ds.product.get (ship_to_country = saved destination) in
        // small concurrent batches. Only AVAILABLE products are inserted;
        // UNAVAILABLE and UNVERIFIED products are skipped and reported.
        const CHECK_BATCH = 5;
        const CHUNK = 5;
        let cursor = 0;
        let pageCancelled = false;

        while (
          cursor < kept.length &&
          imported < requestedCount &&
          !pageCancelled
        ) {
          if (await isCancelled()) {
            cancelled = true;
            pageCancelled = true;
            break;
          }

          const batch: AliExpressProduct[] = [];
          const batchLimit = Math.min(requestedCount - imported, CHECK_BATCH);

          while (cursor < kept.length && batch.length < batchLimit) {
            const product = kept[cursor++];
            if (!product.productId) continue;
            processed++;

            const knownId = known.existingId(product.productId);
            if (knownId !== undefined) {
              if (knownId) await this.updateProductIfChanged(knownId, product);
              duplicates++;
              continue;
            }
            if (known.isClone(product, runGroup)) {
              duplicates++;
              continue;
            }
            known.add(product, runGroup); // reserve so later rows in this run cannot repeat it
            batch.push(product);
          }

          if (batch.length === 0) break;

          // checkProductAvailability never throws: explicit AliExpress refusals
          // are UNAVAILABLE; errors / missing evidence are UNVERIFIED.
          const checks = await Promise.all(
            batch.map(async (product) => ({
              product,
              availability: await client.checkProductAvailability(
                apiConfigId,
                product.productId,
                destinationCode,
              ),
            })),
          );

          checked += checks.length;
          const availableProducts: AliExpressProduct[] = [];
          for (const { product, availability } of checks) {
            if (availability.status === "AVAILABLE") {
              available++;
              availableProducts.push({
                ...product,
                destinationCountry: destinationCode,
                ...(availability.availableStock != null ?
                  { availableStock: availability.availableStock }
                : {}),
              });
            } else if (availability.status === "UNAVAILABLE") {
              unavailable++;
              await createSystemLog({
                userId,
                apiConfigId,
                level: LogLevel.WARN,
                message: `Product unavailable for delivery to ${destinationName} — Skipped.`,
                source: "import-job",
                meta: {
                  jobId,
                  productId: product.productId,
                  productTitle: product.productTitle ?? null,
                  destinationCountry: destinationCode,
                  reason: availability.reason,
                },
              });
            } else {
              unverified++;
              await createSystemLog({
                userId,
                apiConfigId,
                level: LogLevel.WARN,
                message: `Product availability could not be verified for delivery to ${destinationName} — Skipped.`,
                source: "import-job",
                meta: {
                  jobId,
                  productId: product.productId,
                  productTitle: product.productTitle ?? null,
                  destinationCountry: destinationCode,
                  reason: availability.reason,
                },
              });
            }
          }

          // Show availability results before inserting.
          await emit();

          // Insert confirmed-available products in small chunks so progress moves smoothly
          for (let i = 0; i < availableProducts.length; i += CHUNK) {
            if (await isCancelled()) {
              cancelled = true;
              pageCancelled = true;
              break;
            }
            const result = await this.insertProducts(
              availableProducts.slice(i, i + CHUNK),
              userId,
              jobId,
              apiConfigId,
            );
            imported += result.inserted;
            failed += result.failed;
            duplicates += result.skipped;
            await emit();
          }
        }
        if (cancelled) break;

        pageIndex++;

        // Results get worse the deeper you go: stop once 2 whole pages had nothing on-topic.
        irrelevantStreak = relevantCount === 0 ? irrelevantStreak + 1 : 0;
        if (irrelevantStreak >= 2) {
          stoppedEarly = true;
          break;
        }

        if (!page.hasMore) break;

        // Respect rate limit between pages
        await this.sleep(300);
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

    const skipped = unavailable + unverified;
    const availabilityParts: string[] = [];
    if (unavailable > 0) {
      availabilityParts.push(
        unavailable === 1 ?
          `Product unavailable for delivery to ${destinationName} — Skipped.`
        : `${unavailable} products unavailable for delivery to ${destinationName} — Skipped.`,
      );
    }
    if (unverified > 0) {
      availabilityParts.push(
        `${unverified} product(s) could not be verified for delivery to ${destinationName} and were not imported.`,
      );
    }
    const availabilitySummary = availabilityParts.join(" ");

    // Explain every "0 imported" result instead of silently completing.
    let note: string | undefined;
    if (!cancelled && imported < requestedCount) {
      if (retrieved === 0) {
        note = emptyReason ?? "AliExpress returned no products.";
      } else if (processed === 0) {
        const parts = [
          dropped.relevance ?
            `${dropped.relevance} not matching "${effectiveFilters.keyword}"`
          : "",
          dropped.shipping ? `${dropped.shipping} by shipping type` : "",
          dropped.rating ? `${dropped.rating} by rating` : "",
          dropped.price ? `${dropped.price} by price` : "",
          dropped.orders ? `${dropped.orders} by orders` : "",
        ].filter(Boolean);
        note = `AliExpress returned ${retrieved} products but all were removed by your filters (${parts.join(", ")}). Loosen the filters and try again.`;
      } else if (imported === 0 && failed === 0 && skipped > 0) {
        note = `No products were imported. ${availabilitySummary}`;
      } else if (imported > 0 && stoppedEarly) {
        note = `Imported ${imported} matching products. AliExpress stopped returning results relevant to "${effectiveFilters.keyword}".${availabilitySummary ? ` ${availabilitySummary}` : ""}`;
      } else if (imported === 0 && failed === 0) {
        note = `All ${duplicates} matching products were already imported earlier.`;
      } else if (failed > 0) {
        note = `${failed} product(s) failed to save. See System Logs for details.${availabilitySummary ? ` ${availabilitySummary}` : ""}`;
      } else if (imported > 0) {
        note = `Only ${imported} new product(s) were found for the requested ${requestedCount}.${availabilitySummary ? ` ${availabilitySummary}` : ""}`;
      } else if (availabilitySummary) {
        note = availabilitySummary;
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
        stoppedEarly,
        destinationCountry: destinationCode,
        destinationCountryName: destinationName,
        checked,
        available,
        unavailable,
        unverified,
        skipped,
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
      destinationCountry: destinationCode,
      destinationCountryName: destinationName,
      checked,
      available,
      unavailable,
      unverified,
      skipped,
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
    relevantCount: number;
    dropped: {
      relevance: number;
      shipping: number;
      rating: number;
      price: number;
      orders: number;
    };
  } {
    const dropped = {
      relevance: 0,
      shipping: 0,
      rating: 0,
      price: 0,
      orders: 0,
    };
    const kept: AliExpressProduct[] = [];
    let relevantCount = 0;
    const isRelevant = buildRelevanceMatcher(filters.keyword, {
      strict: filters.strictMatch,
      excludeKeywords: filters.excludeKeywords,
    });

    for (const p of products) {
      // 1) keyword relevance first: AliExpress search is fuzzy
      if (!isRelevant(p.productTitle).ok) {
        dropped.relevance++;
        continue;
      }
      relevantCount++;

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
    return { kept, relevantCount, dropped };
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

  private buildProductData(
    product: AliExpressProduct,
    userId: string,
    jobId?: string,
  ) {
    return {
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
    };
  }

  /** One bulk INSERT per page; falls back to row-by-row so one bad row never loses the rest. */
  private async insertProducts(
    products: AliExpressProduct[],
    userId: string,
    jobId: string,
    apiConfigId: string,
  ): Promise<{ inserted: number; failed: number; skipped: number }> {
    try {
      const res = await prisma.product.createMany({
        data: products.map((p) => this.buildProductData(p, userId, jobId)),
        skipDuplicates: true,
      });
      return {
        inserted: res.count,
        failed: 0,
        skipped: products.length - res.count,
      };
    } catch (bulkErr) {
      let inserted = 0;
      let failed = 0;
      for (const p of products) {
        try {
          await prisma.product.create({
            data: this.buildProductData(p, userId, jobId),
          });
          inserted++;
        } catch (err) {
          failed++;
          await createSystemLog({
            userId,
            apiConfigId,
            level: LogLevel.ERROR,
            message: `Failed to import product ${p.productId}`,
            source: "import-job",
            meta: { error: String(err) },
          });
        }
      }
      return { inserted, failed, skipped: 0 };
    }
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
