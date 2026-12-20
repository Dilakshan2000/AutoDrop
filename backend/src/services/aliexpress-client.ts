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
import {
  AvailabilityResult,
  classifyAvailabilityError,
  classifyProductAvailabilityResponse,
} from "./availability";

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
          const body = (await res.text().catch(() => "")).slice(0, 300);
          const httpErr = new AliExpressApiError(
            `HTTP ${res.status}${res.statusText ? ": " + res.statusText : ""}${body ? " - " + body : ""}`,
          ) as AliExpressApiError;
          httpErr.status = res.status;
          throw httpErr;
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

        // Newer IOP gateway error shape: { code, message, type, request_id }
        if (
          data &&
          data.code != null &&
          !["0", "00"].includes(String(data.code)) &&
          (data.message || data.msg) &&
          !Object.keys(data).some((k) => k.endsWith("_response"))
        ) {
          const apiErr = new AliExpressApiError(
            `AliExpress error ${data.code}: ${data.message || data.msg}`,
          ) as AliExpressApiError;
          apiErr.code = data.code;
          apiErr.status = res.status;
          throw apiErr;
        }

        return data;
      } catch (err: any) {
        lastError = err;
        // Deterministic API errors (bad params, auth, permissions, 4xx) never
        // succeed on retry - fail fast instead of hanging for minutes.
        if (
          err instanceof AliExpressApiError &&
          !(err.status === 429 || (err.status != null && err.status >= 500))
        ) {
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

    const keyword = (filters.keyword ?? "").trim();
    if (!keyword && !filters.categoryId) {
      throw new AliExpressApiError(
        "A keyword or category is required to search products.",
      );
    }

    const pageSize = Math.min(
      Math.max(filters.pageSize ?? this.defaultPageSize, 1),
      50,
    );
    const pageIndex = Math.max(filters.pageIndex ?? 1, 1);

    // Official aliexpress.ds.text.search parameter names are camelCase
    // (keyWord / pageSize / pageIndex / sortBy). The previous snake_case names
    // (keyword, page_size, page_index) were ignored by AliExpress, so every
    // search came back empty and imports finished with 0 products.
    const params: Record<string, string> = {
      keyWord: keyword,
      countryCode: filters.destinationCountry ?? env.ALIEXPRESS_DEFAULT_COUNTRY,
      currency: filters.currency ?? env.ALIEXPRESS_DEFAULT_CURRENCY,
      local: env.ALIEXPRESS_DEFAULT_LOCALE,
      pageSize: String(pageSize),
      pageIndex: String(pageIndex),
    };
    if (filters.categoryId) params.categoryId = String(filters.categoryId);

    const sortBy = this.mapSort(filters.sort);
    let data: any;
    if (sortBy) {
      try {
        data = await this.request("aliexpress.ds.text.search", {
          ...params,
          sortBy,
        });
      } catch (err: any) {
        // An unsupported sort value must never block the import: retry unsorted.
        if (
          err instanceof AliExpressApiError &&
          err.status !== 429 &&
          !(err.status && err.status >= 500)
        ) {
          data = await this.request("aliexpress.ds.text.search", params);
        } else {
          throw err;
        }
      }
    } else {
      data = await this.request("aliexpress.ds.text.search", params);
    }
    return this.normalizeSearchResponse(data, pageIndex, pageSize);
  }

  private mapSort(sort?: string): string | null {
    if (!sort) return null;
    const map: Record<string, string> = {
      salesDesc: "orders,desc",
      orders: "orders,desc",
      priceAsc: "min_price,asc",
      priceDesc: "max_price,desc",
    };
    return map[sort] ?? (sort.includes(",") ? sort : null);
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

  /**
   * Verify REAL destination availability for a product with
   * `aliexpress.ds.product.get` + `ship_to_country=<destination>`.
   *
   * Never throws: API errors are classified as UNAVAILABLE (explicit refusal
   * such as SHIP_TO_COUNTRY_PROHIBITED / All SKU Unsaleable / offline) or
   * UNVERIFIED (system/network/unknown errors) so the import can continue.
   */
  async checkProductAvailability(
    apiConfigId: string,
    productId: string,
    countryCode: string,
  ): Promise<AvailabilityResult> {
    try {
      const data = await this.getProductDetails(
        apiConfigId,
        productId,
        countryCode,
      );
      return classifyProductAvailabilityResponse(data, countryCode);
    } catch (err) {
      return classifyAvailabilityError(err);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Response normalization                                            */
  /* ------------------------------------------------------------------ */

  /** Depth-limited search for the array of product objects in any response shape. */
  private findProductArray(node: any, depth = 0): any[] | null {
    if (!node || depth > 6) return null;
    if (Array.isArray(node)) {
      if (
        node.length > 0 &&
        node.every((x) => x && typeof x === "object") &&
        node.some(
          (x) =>
            x.itemId != null ||
            x.item_id != null ||
            x.product_id != null ||
            x.productId != null,
        )
      ) {
        return node;
      }
      for (const el of node) {
        const found = this.findProductArray(el, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (typeof node === "object") {
      for (const key of [
        "selection_search_product",
        "products",
        "product",
        "items",
        "result",
        "data",
      ]) {
        if (node[key] !== undefined) {
          const found = this.findProductArray(node[key], depth + 1);
          if (found) return found;
        }
      }
      for (const v of Object.values(node)) {
        const found = this.findProductArray(v, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  private normalizeSearchResponse(
    data: any,
    requestedPageIndex = 1,
    requestedPageSize = 20,
  ): PaginatedSearchResult & { debug?: string } {
    const respKey =
      Object.keys(data).find((k) => /text_search_response$/i.test(k)) ??
      Object.keys(data).find((k) => /_response$/i.test(k));
    const resp = respKey ? data[respKey] : data;

    const code = resp?.code ?? resp?.resp_code ?? resp?.data?.code;
    if (code != null && !["00", "0", "200"].includes(String(code))) {
      throw new AliExpressApiError(
        `AliExpress search error ${code}: ${resp.msg || resp.message || resp.sub_msg || "request rejected"}`,
      ) as AliExpressApiError;
    }

    const dataBlock = resp?.data ?? resp?.result ?? resp ?? {};
    const productsRaw = this.findProductArray(resp) ?? [];
    const products: AliExpressProduct[] = productsRaw
      .map((p: any) => this.normalizeProduct(p))
      .filter((p: AliExpressProduct) => !!p.productId);

    const pageIndex =
      Number(
        dataBlock.pageIndex ?? dataBlock.page_index ?? requestedPageIndex,
      ) || requestedPageIndex;
    const pageSize =
      Number(dataBlock.pageSize ?? dataBlock.page_size ?? requestedPageSize) ||
      requestedPageSize;
    const totalCount =
      Number(dataBlock.totalCount ?? dataBlock.total_count ?? 0) || 0;

    const result: PaginatedSearchResult & { debug?: string } = {
      products,
      pageIndex,
      pageSize,
      totalCount,
      hasMore:
        products.length > 0 &&
        (products.length >= Math.min(pageSize, requestedPageSize) ||
          pageIndex * pageSize < totalCount),
    };
    if (products.length === 0) {
      // Keep a short snapshot of what AliExpress really returned for diagnosis.
      try {
        result.debug = JSON.stringify(data).slice(0, 1500);
      } catch {
        result.debug = "unserializable response";
      }
    }
    return result;
  }

  private toAbsoluteUrl(u: any): string | null {
    if (!u) return null;
    const str = String(u).trim();
    if (!str) return null;
    if (str.startsWith("//")) return `https:${str}`;
    if (/^https?:\/\//i.test(str)) return str;
    return `https://${str.replace(/^\/+/, "")}`;
  }

  private normalizeProduct(p: any): AliExpressProduct {
    const num = (v: any): number | undefined => {
      if (v == null || v === "") return undefined;
      const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };

    const price = num(
      p.targetSalePrice ??
        p.target_sale_price ??
        p.salePrice ??
        p.sale_price ??
        p.app_sale_price,
    );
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

    // rating: "score" (0-5) or evaluateRate ("94.0%" -> 4.7)
    let rating = num(p.score ?? p.product_rating ?? p.rating);
    if (rating === undefined) {
      const er = num(p.evaluateRate ?? p.evaluate_rate);
      if (er !== undefined)
        rating = er > 5 ? Math.round((er / 20) * 10) / 10 : er;
    }
    const orders = p.orders ?? p.lastest_volume ?? p.sales ?? null;
    const id = String(
      p.itemId ?? p.item_id ?? p.product_id ?? p.productId ?? "",
    );

    return {
      productId: id,
      productTitle: p.title ?? p.product_title ?? p.subject ?? null,
      productUrl:
        this.toAbsoluteUrl(p.itemUrl ?? p.product_url) ??
        (id ? `https://www.aliexpress.com/item/${id}.html` : null),
      productImage: this.toAbsoluteUrl(
        p.itemMainPic ?? p.product_main_image_url ?? p.image,
      ),
      categoryId: p.categoryId ?? p.category_id ?? null,
      categoryName: p.categoryName ?? p.category_name ?? null,
      supplierPrice: price,
      shippingPrice,
      totalCost: price !== undefined ? price + (shippingPrice ?? 0) : undefined,
      currency:
        p.targetOriginalPriceCurrency ??
        p.targetSalePriceCurrency ??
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
