import crypto from "crypto";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { encrypt, decrypt } from "../lib/encryption";
import {
  AliExpressProduct,
  ProductSearchFilters,
  PaginatedSearchResult,
} from "../types";
import { createSystemLog } from "./logging";

/**
 * In-memory mutex to prevent concurrent token refreshes for the same apiConfigId.
 * In a multi-instance deployment, consider using a Redis/distributed lock instead.
 */
const refreshMutex = new Map<string, Promise<string>>();

export class AliExpressApiError extends Error {
  code?: string | number;
  subCode?: string;
  subMsg?: string;
  status?: number;

  constructor(message: string) {
    super(message);
    this.name = "AliExpressApiError";
  }
}

/**
 * AliExpress Open Platform - Dropshipping API Client
 *
 * Official endpoints used:
 *   - POST {BASE}/?method=aliexpress.ds.text.search   (keyword product search)
 *   - POST {BASE}/?method=aliexpress.ds.product.get   (full product details)
 *
 * Authentication: OAuth 2.0 access token + HMAC-SHA256 request signing.
 * Signing: upper-case HMAC-SHA256 of all request parameters sorted by name,
 *           keyed with the App Secret. Carries app_key, access_token, method,
 *           timestamp, sign_method=sha256, sign.
 */
export class AliExpressClient {
  private appKey: string;
  private appSecret: string;
  private accessToken: string | null;
  private baseUrl: string;
  private readonly defaultPageSize: number;

  constructor({
    appKey,
    appSecret,
    accessToken = null,
    baseUrl = env.ALIEXPRESS_API_BASE,
  }: {
    appKey: string;
    appSecret: string;
    accessToken?: string | null;
    baseUrl?: string;
  }) {
    this.appKey = appKey;
    this.appSecret = appSecret;
    this.accessToken = accessToken;
    this.baseUrl = baseUrl;
    this.defaultPageSize = env.ALIEXPRESS_DEFAULT_PAGE_SIZE;
  }

  /* ------------------------------------------------------------------ */
  /*  Signing                                                           */
  /* ------------------------------------------------------------------ */

  private sign(params: Record<string, string>): string {
    // Sort parameters by name, concatenate key+value, HMAC-SHA256 with appSecret,
    // uppercase hex digest.
    const sorted = Object.keys(params)
      .sort()
      .map((k) => `${k}${params[k]}`)
      .join("");
    return crypto
      .createHmac("sha256", this.appSecret)
      .update(sorted, "utf8")
      .digest("hex")
      .toUpperCase();
  }

  private buildCommonParams(method: string): Record<string, string> {
    // IOP expects the timestamp as epoch milliseconds.
    return {
      app_key: this.appKey,
      method,
      sign_method: "sha256",
      timestamp: String(Date.now()),
      ...(this.accessToken ? { access_token: this.accessToken } : {}),
    };
  }

  /**
   * Base URL of the IOP REST gateway (used for /auth/token/create and
   * /auth/token/refresh). Derived from ALIEXPRESS_OAUTH_BASE so no new
   * environment variable is required:
   *   https://api-sg.aliexpress.com/oauth -> https://api-sg.aliexpress.com/rest
   */
  private get restBase(): string {
    const base = env.ALIEXPRESS_OAUTH_BASE.replace(/\/+$/, "");
    return /\/oauth$/i.test(base) ?
        base.replace(/\/oauth$/i, "/rest")
      : `${base}/rest`;
  }

  /**
   * Signed call to an IOP REST endpoint such as "/auth/token/create".
   * REST signing = HMAC-SHA256(secret, apiPath + sortedKeyValueConcat), upper hex.
   * NOTE: the legacy "/oauth/token" URL does not exist on api-sg.aliexpress.com
   * and returns HTTP 404, which is why the authorize step used to fail.
   */
  private async restCall(
    apiPath: string,
    params: Record<string, string>,
  ): Promise<any> {
    const all: Record<string, string> = {
      app_key: this.appKey,
      sign_method: "sha256",
      timestamp: String(Date.now()),
      ...params,
    };
    const sorted = Object.keys(all)
      .sort()
      .map((k) => `${k}${all[k]}`)
      .join("");
    all.sign = crypto
      .createHmac("sha256", this.appSecret)
      .update(apiPath + sorted, "utf8")
      .digest("hex")
      .toUpperCase();

    const url = `${this.restBase}${apiPath}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
          Accept: "application/json",
        },
        body: new URLSearchParams(all).toString(),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON body handled below */
    }

    const describe = () =>
      data?.error_description ||
      data?.message ||
      data?.msg ||
      data?.sub_msg ||
      data?.error ||
      (text ? text.slice(0, 300) : "") ||
      res.statusText ||
      "no response body";

    if (!res.ok) {
      const e = new AliExpressApiError(
        `AliExpress ${apiPath} failed (HTTP ${res.status}): ${describe()}`,
      );
      e.status = res.status;
      throw e;
    }
    if (!data) {
      throw new AliExpressApiError(
        `Unexpected response from AliExpress ${apiPath}: ${text.slice(0, 200)}`,
      );
    }
    // IOP error shape: { code: "<non-zero>", message, type, request_id }
    const code = data.code;
    if (
      code !== undefined &&
      code !== null &&
      String(code) !== "0" &&
      !data.access_token
    ) {
      const e = new AliExpressApiError(
        `AliExpress error ${code}: ${describe()}`,
      );
      e.code = code;
      e.status = res.status;
      throw e;
    }
    if (data.error && !data.access_token) {
      const e = new AliExpressApiError(describe());
      e.code = data.error;
      throw e;
    }
    return data;
  }

  private normalizeTokenResponse(data: any) {
    const expireTime = Number(data.expire_time ?? 0);
    const refreshValidTime = Number(data.refresh_token_valid_time ?? 0);
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in ?? data.expire_in,
      expire_time: expireTime > 0 ? expireTime : undefined, // epoch ms
      refresh_expires_in:
        data.refresh_expires_in ??
        (refreshValidTime > Date.now() ?
          Math.round((refreshValidTime - Date.now()) / 1000)
        : undefined),
      token_type: data.token_type,
      scope: data.scope,
      user_id: data.user_id,
      seller_id: data.seller_id,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  HTTP request with retry + exponential backoff                     */
  /* ------------------------------------------------------------------ */

  private async request<T = any>(
    method: string,
    params: Record<string, string>,
    retries = 3,
  ): Promise<T> {
    const common = this.buildCommonParams(method);
    const allParams = { ...common, ...params };
    allParams.sign = this.sign(allParams);

    const url = `${this.baseUrl}?method=${encodeURIComponent(method)}`;

    let lastError: any = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
          },
          body: new URLSearchParams(allParams).toString(),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (res.status === 429) {
          const apiErr = new AliExpressApiError(
            "AliExpress rate limit exceeded. Please retry later.",
          );
          apiErr.status = 429;
          throw apiErr;
        }
        if (!res.ok) {
          throw new AliExpressApiError(`HTTP ${res.status}: ${res.statusText}`);
        }

        const text = await res.text();
        let data: any;
        try {
          data = JSON.parse(text);
        } catch {
          throw new AliExpressApiError(
            `Non-JSON response (HTTP ${res.status}): ${text.slice(0, 200)}`,
          );
        }

        // AliExpress wraps responses under "{method.replace('.', '_')}_response"
        // or returns an {error_response}.
        if (data.error_response) {
          const err = data.error_response;
          const apiErr = new AliExpressApiError(
            err.sub_msg || err.msg || "AliExpress API error",
          ) as AliExpressApiError;
          apiErr.code = err.code;
          apiErr.subCode = err.sub_code;
          apiErr.subMsg = err.sub_msg;
          apiErr.status = res.status;

          // Auth errors -> throw so caller can refresh
          if (
            apiErr.subCode &&
            /invalid_session|access_token|invalid.access.token/i.test(
              String(apiErr.subCode),
            )
          ) {
            throw apiErr;
          }
          throw apiErr;
        }

        return data;
      } catch (err: any) {
        lastError = err;
        if (
          err instanceof AliExpressApiError &&
          err.subCode &&
          /invalid_session|access_token/i.test(String(err.subCode))
        ) {
          // Don't retry auth errors
          throw err;
        }
        if (err.name === "AbortError") {
          // timeout - retry
          continue;
        }
        // network / transient - retry with backoff
        if (attempt < retries) {
          const backoffMs = Math.min(1000 * 2 ** attempt, 30000);
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  /* ------------------------------------------------------------------ */
  /*  Token management                                                  */
  /* ------------------------------------------------------------------ */

  async getAccessToken(apiConfigId: string): Promise<string> {
    // Fetch latest encrypted tokens from DB
    const cfg = await prisma.apiConfig.findUnique({
      where: { id: apiConfigId },
    });
    if (!cfg) {
      throw new Error("API config not found");
    }
    const token = cfg.accessToken ? decrypt(cfg.accessToken) : null;
    const refreshToken = cfg.refreshToken ? decrypt(cfg.refreshToken) : null;
    const expiresAt = cfg.tokenExpiresAt;

    // If token still valid (with 5 min margin), use it. A manually pasted
    // token has no stored expiry, so treat it as usable and let the API
    // reject it if it has actually expired.
    if (
      token &&
      (!expiresAt || new Date(expiresAt).getTime() > Date.now() + 5 * 60 * 1000)
    ) {
      this.accessToken = token;
      return token;
    }

    // Try refresh with mutex to prevent concurrent refreshes
    if (refreshToken) {
      // Check if a refresh is already in progress for this config
      const existing = refreshMutex.get(apiConfigId);
      if (existing) {
        // Wait for the in-progress refresh to complete
        try {
          return await existing;
        } catch {
          // If the shared refresh failed, fall through to attempt our own
        }
      }

      // Create a new refresh promise and store it in the mutex
      const refreshPromise = this.performTokenRefresh(
        apiConfigId,
        cfg,
        refreshToken,
      );
      refreshMutex.set(apiConfigId, refreshPromise);

      try {
        const newToken = await refreshPromise;
        return newToken;
      } finally {
        // Clean up mutex entry after completion (success or failure)
        if (refreshMutex.get(apiConfigId) === refreshPromise) {
          refreshMutex.delete(apiConfigId);
        }
      }
    }

    throw new Error("No valid access token. Please authorize the app first.");
  }

  /**
   * Performs the actual token refresh. Called via mutex to ensure only one
   * refresh runs at a time per apiConfigId.
   */
  private async performTokenRefresh(
    apiConfigId: string,
    cfg: any,
    refreshToken: string,
  ): Promise<string> {
    try {
      const refreshed = await this.refreshTokenFlow(refreshToken);
      await prisma.apiConfig.update({
        where: { id: apiConfigId },
        data: {
          accessToken: encrypt(refreshed.access_token),
          refreshToken:
            refreshed.refresh_token ?
              encrypt(refreshed.refresh_token)
            : cfg.refreshToken,
          tokenExpiresAt:
            refreshed.expires_in ?
              new Date(Date.now() + refreshed.expires_in * 1000)
            : null,
          refreshExpiresAt:
            refreshed.refresh_expires_in ?
              new Date(Date.now() + refreshed.refresh_expires_in * 1000)
            : null,
          isAuthorized: true,
          apiStatus: "AUTHORIZED",
          updatedAt: new Date(),
        },
      });
      this.accessToken = refreshed.access_token;
      return refreshed.access_token;
    } catch (err: any) {
      await createSystemLog({
        level: "WARN",
        message: "Token refresh failed, re-authorization required",
        source: "api-client",
        apiConfigId,
        meta: { error: err?.message },
      });
      throw new Error(
        "Access token expired and refresh failed. Please re-authorize.",
      );
    }
  }

  /**
   * Refresh an expired access token via the IOP REST endpoint
   *   POST https://api-sg.aliexpress.com/rest/auth/token/refresh
   */
  private async refreshTokenFlow(refreshToken: string): Promise<any> {
    const data = await this.restCall("/auth/token/refresh", {
      refresh_token: refreshToken,
    });
    if (!data.access_token) {
      throw new AliExpressApiError(
        `Token refresh response missing access_token: ${JSON.stringify(data).slice(0, 200)}`,
      );
    }
    return this.normalizeTokenResponse(data);
  }

  /**
   * Exchange the OAuth authorization `code` (received on the callback URL)
   * for an access token using the IOP REST endpoint
   *   POST https://api-sg.aliexpress.com/rest/auth/token/create
   * (signed with the App Secret; redirect_uri is not part of this call).
   */
  async exchangeCodeForToken(
    code: string,
    _redirectUri?: string,
  ): Promise<any> {
    let lastError: any = null;
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const data = await this.restCall("/auth/token/create", { code });
        if (!data.access_token) {
          throw new AliExpressApiError(
            `Token response missing access_token: ${JSON.stringify(data).slice(0, 200)}`,
          );
        }
        return this.normalizeTokenResponse(data);
      } catch (err: any) {
        lastError = err;
        // Auth codes are single-use: never retry API / 4xx errors.
        if (err instanceof AliExpressApiError) throw err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  /* ------------------------------------------------------------------ */
  /*  Search: aliexpress.ds.text.search                                 */
  /* ------------------------------------------------------------------ */

  async searchProducts(
    apiConfigId: string,
    filters: ProductSearchFilters,
  ): Promise<PaginatedSearchResult> {
    await this.getAccessToken(apiConfigId);

    const pageSize = filters.pageSize ?? this.defaultPageSize;
    const pageIndex = filters.pageIndex ?? 1;
    const country =
      filters.destinationCountry ?? env.ALIEXPRESS_DEFAULT_COUNTRY;
    const currency = filters.currency ?? env.ALIEXPRESS_DEFAULT_CURRENCY;
    const locale = env.ALIEXPRESS_DEFAULT_LOCALE;

    const params: Record<string, string> = {
      keyword: filters.keyword ?? "",
      countryCode: country,
      currency,
      local: locale,
      page_size: String(pageSize),
      page_index: String(pageIndex),
    };

    if (filters.sort) params.sort = filters.sort;

    const data = await this.request("aliexpress.ds.text.search", params);
    return this.normalizeSearchResponse(data);
  }

  /* ------------------------------------------------------------------ */
  /*  Product detail: aliexpress.ds.product.get                         */
  /* ------------------------------------------------------------------ */

  async getProductDetails(
    apiConfigId: string,
    productId: string,
    country?: string,
    currency?: string,
  ): Promise<any> {
    await this.getAccessToken(apiConfigId);

    const params: Record<string, string> = {
      product_id: productId,
      ship_to_country: country ?? env.ALIEXPRESS_DEFAULT_COUNTRY,
    };
    if (currency) params.target_currency = currency;
    const lang = env.ALIEXPRESS_DEFAULT_LOCALE.split("_")[0];
    params.target_language = lang;

    const data = await this.request("aliexpress.ds.product.get", params);
    return data;
  }

  /* ------------------------------------------------------------------ */
  /*  Response normalization                                            */
  /* ------------------------------------------------------------------ */

  private normalizeSearchResponse(data: any): PaginatedSearchResult {
    const respKey = Object.keys(data).find((k) =>
      k.toLowerCase().includes("text_search_response"),
    );
    const resp = respKey ? data[respKey] : data;
    const code = resp.code;

    if (code !== "00" && code !== 0 && code !== "0") {
      throw new AliExpressApiError(
        resp.msg || `API returned code ${code}`,
      ) as AliExpressApiError;
      // note: throw unreachable; kept for clarity
    }

    const dataBlock = resp.data ?? resp;
    const productsRaw =
      dataBlock?.products?.selection_search_product ??
      dataBlock?.products ??
      [];

    const products: AliExpressProduct[] =
      Array.isArray(productsRaw) ?
        productsRaw.map((p: any) => this.normalizeProduct(p))
      : [];

    const pageIndex = Number(dataBlock.pageIndex ?? dataBlock.page_index ?? 1);
    const pageSize = Number(
      dataBlock.pageSize ?? dataBlock.page_size ?? products.length,
    );
    const totalCount = Number(
      dataBlock.totalCount ?? dataBlock.total_count ?? products.length,
    );

    return {
      products,
      pageIndex,
      pageSize,
      totalCount,
      hasMore: pageIndex * pageSize < totalCount,
    };
  }

  private normalizeProduct(p: any): AliExpressProduct {
    // AliExpress dropshipping text search returns lowercase camel fields
    const price =
      parseFloat(p.targetSalePrice ?? p.target_sale_price ?? "0") || undefined;
    const origPrice =
      parseFloat(p.targetOriginalPrice ?? p.target_original_price ?? "0") ||
      undefined;
    // AliExpress returns shipping cost in dedicated fields; fall back to 0 (free/unknown) rather than
    // miscomputing it as the discount between original and sale price.
    const shippingRaw =
      p.shippingPrice ??
      p.shipping_price ??
      p.shippingFee ??
      p.shipping_fee ??
      p.freightPrice ??
      p.freight_price ??
      null;
    const shippingPrice =
      shippingRaw != null && shippingRaw !== "" ?
        parseFloat(String(shippingRaw)) || 0
      : undefined;
    const rating = parseFloat(p.score ?? p.product_rating ?? "0") || undefined;
    const orders = p.orders ?? p.lastest_volume ?? null;

    return {
      productId: String(p.itemId ?? p.product_id ?? ""),
      productTitle: p.title ?? p.product_title ?? null,
      productUrl: p.itemUrl ?? p.product_url ?? null,
      productImage: p.itemMainPic ?? p.product_main_image_url ?? null,
      categoryId: p.categoryId ?? p.category_id ?? null,
      categoryName: p.categoryName ?? p.category_name ?? null,
      supplierPrice: price,
      shippingPrice,
      totalCost: price !== undefined ? price + (shippingPrice ?? 0) : undefined,
      currency:
        p.targetOriginalPriceCurrency ??
        p.currency_code ??
        env.ALIEXPRESS_DEFAULT_CURRENCY,
      productRating: rating,
      ordersCount: orders != null ? String(orders) : null,
      shippingType: p.shippingType ?? p.shipping_type ?? null,
      shippingMethod: p.shippingMethod ?? p.shipping_method ?? null,
      destinationCountry: p.destinationCountry ?? p.destination_country ?? null,
      estimatedDelivery: p.estimatedDelivery ?? p.estimated_delivery ?? null,
      availableStock: p.availableStock ?? p.available_stock ?? null,
      variants: p.variants ?? p.skus ?? null,
      specifications: p.specifications ?? null,
      productDescription: p.productDescription ?? p.product_description ?? null,
    };
  }
}
