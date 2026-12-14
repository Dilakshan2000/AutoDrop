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
    const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    return {
      app_key: this.appKey,
      method,
      sign_method: "sha256",
      timestamp,
      ...(this.accessToken ? { access_token: this.accessToken } : {}),
      v: "2.0",
      format: "json",
    };
  }

  /* ------------------------------------------------------------------ */
  /*  HTTP request with retry + exponential backoff                     */
  /* ------------------------------------------------------------------ */

  private async request<T = any>(
    method: string,
    params: Record<string, string>,
    retries = 3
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
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
          body: new URLSearchParams(allParams).toString(),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (res.status === 429) {
          const apiErr = new AliExpressApiError("AliExpress rate limit exceeded. Please retry later.");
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
            `Non-JSON response (HTTP ${res.status}): ${text.slice(0, 200)}`
          );
        }

        // AliExpress wraps responses under "{method.replace('.', '_')}_response"
        // or returns an {error_response}.
        if (data.error_response) {
          const err = data.error_response;
          const apiErr = new AliExpressApiError(
            err.sub_msg || err.msg || "AliExpress API error"
          ) as AliExpressApiError;
          apiErr.code = err.code;
          apiErr.subCode = err.sub_code;
          apiErr.subMsg = err.sub_msg;
          apiErr.status = res.status;

          // Auth errors -> throw so caller can refresh
          if (apiErr.subCode && /invalid_session|access_token|invalid.access.token/i.test(String(apiErr.subCode))) {
            throw apiErr;
          }
          throw apiErr;
        }

        return data;
      } catch (err: any) {
        lastError = err;
        if (err instanceof AliExpressApiError && err.subCode && /invalid_session|access_token/i.test(String(err.subCode))) {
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
    const cfg = await prisma.apiConfig.findUnique({ where: { id: apiConfigId } });
    if (!cfg) {
      throw new Error("API config not found");
    }
    const token = cfg.accessToken ? decrypt(cfg.accessToken) : null;
    const refreshToken = cfg.refreshToken ? decrypt(cfg.refreshToken) : null;
    const expiresAt = cfg.tokenExpiresAt;

    // If token still valid (with 5 min margin), use it. A manually pasted
    // token has no stored expiry, so treat it as usable and let the API
    // reject it if it has actually expired.
    if (token && (!expiresAt || new Date(expiresAt).getTime() > Date.now() + 5 * 60 * 1000)) {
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
      const refreshPromise = this.performTokenRefresh(apiConfigId, cfg, refreshToken);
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
    refreshToken: string
  ): Promise<string> {
    try {
      const refreshed = await this.refreshTokenFlow(refreshToken);
      await prisma.apiConfig.update({
        where: { id: apiConfigId },
        data: {
          accessToken: encrypt(refreshed.access_token),
          refreshToken: refreshed.refresh_token
            ? encrypt(refreshed.refresh_token)
            : cfg.refreshToken,
          tokenExpiresAt: refreshed.expires_in
            ? new Date(Date.now() + refreshed.expires_in * 1000)
            : null,
          refreshExpiresAt: refreshed.refresh_expires_in
            ? new Date(Date.now() + refreshed.refresh_expires_in * 1000)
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
      throw new Error("Access token expired and refresh failed. Please re-authorize.");
    }
  }

  /**
   * Refresh an expired access token using the AliExpress IOP OAuth 2.0 token endpoint.
   *
   * IOP uses standard OAuth 2.0 refresh flow:
   *   POST https://api-sg.aliexpress.com/oauth/token
   *   grant_type=refresh_token
   *   refresh_token=<refresh_token>
   *   client_id=<app_key>
   *   client_secret=<app_secret>
   */
  private async refreshTokenFlow(refreshToken: string): Promise<any> {
    const tokenUrl = `${env.ALIEXPRESS_OAUTH_BASE}/token`;

    const params = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: this.appKey,
      client_secret: this.appSecret,
    });

    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
        Accept: "application/json",
      },
      body: params.toString(),
    });

    // Read response body safely as text first
    const text = await res.text();

    // Handle non-2xx responses
    if (!res.ok) {
      let errorMsg = `HTTP ${res.status}: ${res.statusText}`;
      try {
        const errorData = JSON.parse(text);
        if (errorData.error_description) {
          errorMsg = errorData.error_description;
        } else if (errorData.error) {
          errorMsg = errorData.error;
        } else if (errorData.message) {
          errorMsg = errorData.message;
        }
      } catch {
        if (text) errorMsg = text.slice(0, 500);
      }
      const apiErr = new AliExpressApiError(errorMsg);
      apiErr.status = res.status;
      throw apiErr;
    }

    // Handle empty response
    if (!text || text.trim() === "") {
      throw new AliExpressApiError("Empty response from token refresh endpoint");
    }

    // Parse JSON response
    let data: any;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new AliExpressApiError(
        `Malformed JSON response from token refresh endpoint: ${text.slice(0, 200)}`
      );
    }

    // Check for OAuth error response
    if (data.error) {
      const errorMsg = data.error_description || data.error || "Token refresh failed";
      const apiErr = new AliExpressApiError(errorMsg);
      apiErr.code = data.error;
      throw apiErr;
    }

    // Successful response should contain access_token
    if (!data.access_token) {
      throw new AliExpressApiError(
        `Token refresh response missing access_token: ${JSON.stringify(data).slice(0, 200)}`
      );
    }

    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in,
      refresh_expires_in: data.refresh_expires_in,
      token_type: data.token_type,
      scope: data.scope,
    };
  }

  /**
   * Exchange the OAuth authorization `code` (received on the callback URL)
   * for an access token using the AliExpress IOP (International Open Platform)
   * OAuth 2.0 token endpoint.
   *
   * IOP uses standard OAuth 2.0 (not TOP signed requests):
   *   POST https://api-sg.aliexpress.com/oauth/token
   *   grant_type=authorization_code
   *   code=<authorization_code>
   *   redirect_uri=<redirect_uri>
   *   client_id=<app_key>
   *   client_secret=<app_secret>
   */
  async exchangeCodeForToken(code: string, redirectUri: string): Promise<any> {
    const tokenUrl = `${env.ALIEXPRESS_OAUTH_BASE}/token`;

    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: this.appKey,
      client_secret: this.appSecret,
    });

    let lastError: any = null;
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        const res = await fetch(tokenUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
            Accept: "application/json",
          },
          body: params.toString(),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        // Read response body safely as text first
        const text = await res.text();

        // Handle non-2xx responses
        if (!res.ok) {
          // Try to parse error response
          let errorMsg = `HTTP ${res.status}: ${res.statusText}`;
          try {
            const errorData = JSON.parse(text);
            if (errorData.error_description) {
              errorMsg = errorData.error_description;
            } else if (errorData.error) {
              errorMsg = errorData.error;
            } else if (errorData.message) {
              errorMsg = errorData.message;
            }
          } catch {
            // If not JSON, use text (truncated)
            if (text) errorMsg = text.slice(0, 500);
          }
          const apiErr = new AliExpressApiError(errorMsg);
          apiErr.status = res.status;
          throw apiErr;
        }

        // Handle empty response
        if (!text || text.trim() === "") {
          throw new AliExpressApiError("Empty response from token endpoint");
        }

        // Parse JSON response
        let data: any;
        try {
          data = JSON.parse(text);
        } catch (e) {
          throw new AliExpressApiError(
            `Malformed JSON response from token endpoint: ${text.slice(0, 200)}`
          );
        }

        // Check for OAuth error response (standard OAuth 2.0 error format)
        if (data.error) {
          const errorMsg = data.error_description || data.error || "Token exchange failed";
          const apiErr = new AliExpressApiError(errorMsg);
          apiErr.code = data.error;
          throw apiErr;
        }

        // Successful response should contain access_token
        if (!data.access_token) {
          throw new AliExpressApiError(
            `Token response missing access_token: ${JSON.stringify(data).slice(0, 200)}`
          );
        }

        // Normalize response to match expected format
        return {
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_in: data.expires_in,
          refresh_expires_in: data.refresh_expires_in,
          token_type: data.token_type,
          scope: data.scope,
        };
      } catch (err: any) {
        lastError = err;
        // Don't retry on auth errors or client errors (4xx)
        if (err instanceof AliExpressApiError && err.status && err.status >= 400 && err.status < 500) {
          throw err;
        }
        if (err.name === "AbortError") {
          // timeout - retry
          continue;
        }
        // Network/transient errors - retry with backoff
        if (attempt < 2) {
          const backoffMs = Math.min(1000 * 2 ** attempt, 10000);
          await new Promise((r) => setTimeout(r, backoffMs));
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
    filters: ProductSearchFilters
  ): Promise<PaginatedSearchResult> {
    await this.getAccessToken(apiConfigId);

    const pageSize = filters.pageSize ?? this.defaultPageSize;
    const pageIndex = filters.pageIndex ?? 1;
    const country = filters.destinationCountry ?? env.ALIEXPRESS_DEFAULT_COUNTRY;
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
    currency?: string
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
      k.toLowerCase().includes("text_search_response")
    );
    const resp = respKey ? data[respKey] : data;
    const code = resp.code;

    if (code !== "00" && code !== 0 && code !== "0") {
      throw new AliExpressApiError(
        resp.msg || `API returned code ${code}`
      ) as AliExpressApiError;
      // note: throw unreachable; kept for clarity
    }

    const dataBlock = resp.data ?? resp;
    const productsRaw =
      dataBlock?.products?.selection_search_product ?? dataBlock?.products ?? [];

    const products: AliExpressProduct[] = Array.isArray(productsRaw)
      ? productsRaw.map((p: any) => this.normalizeProduct(p))
      : [];

    const pageIndex = Number(dataBlock.pageIndex ?? dataBlock.page_index ?? 1);
    const pageSize = Number(dataBlock.pageSize ?? dataBlock.page_size ?? products.length);
    const totalCount = Number(dataBlock.totalCount ?? dataBlock.total_count ?? products.length);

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
    const price = parseFloat(p.targetSalePrice ?? p.target_sale_price ?? "0") || undefined;
    const origPrice = parseFloat(p.targetOriginalPrice ?? p.target_original_price ?? "0") || undefined;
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
      shippingRaw != null && shippingRaw !== ""
        ? (parseFloat(String(shippingRaw)) || 0)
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
      currency: p.targetOriginalPriceCurrency ?? p.currency_code ?? env.ALIEXPRESS_DEFAULT_CURRENCY,
      productRating: rating,
      ordersCount: String(orders ?? null),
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
