/**
 * Real AliExpress destination-availability verification for `aliexpress.ds.product.get`.
 *
 * Availability is only reported as AVAILABLE when AliExpress returns positive
 * delivery evidence for the requested country:
 *   - product_status_type is an on-sale status (e.g. "onSelling"/"onselling"),
 *   - logistics_info_dto.ship_to_country matches the requested destination,
 *   - logistics_info_dto.delivery_time is a positive lead time,
 *   - and SKU stock (when supplied) is not zero across every SKU.
 *
 * Explicit AliExpress refusal signals (e.g. SHIP_TO_COUNTRY_PROHIBITED,
 * "Item is not allowed to this country", "All SKU Unsaleable", offline product,
 * ITEM_ID_NOT_FOUND) are reported as UNAVAILABLE.
 *
 * Anything else - system errors, timeouts, malformed/partial responses, a
 * different ship-to country, missing logistics - is UNVERIFIED and must not be
 * treated as available.
 */

export type AvailabilityStatus = "AVAILABLE" | "UNAVAILABLE" | "UNVERIFIED";

export type AvailabilityResult = {
  status: AvailabilityStatus;
  reason: string;
  productStatusType?: string | null;
  deliveryTime?: number | null;
  availableStock?: number | null;
};

const SUCCESS_CODES = new Set(["", "0", "00", "000", "200"]);
const ON_SALE_STATUSES = new Set([
  "onselling",
  "onsale",
  "online",
  "available",
  "active",
]);
const OFF_SALE_STATUS_PATTERN =
  /offline|off.?shelf|off.?sale|unsaleable|unavailable|sold.?out|inactive|closed|removed|delisted|expired/;

const UNAVAILABLE_PATTERNS: RegExp[] = [
  /item[-_ ]?id[-_ ]?not[-_ ]?found|item[-_ ]?not[-_ ]?found|product[-_ ]?not[-_ ]?found|invalid[-_ ]?(?:item|product)[-_ ]?id|bad[-_ ]?(?:item|product)[-_ ]?id/,
  /ship[-_ ]?to[-_ ]?country[-_ ]?prohibited|not allowed to (?:this|the|your) country|not allowed for (?:this|the|your) country|(?:item|product) is not allowed|not allowed to (?:ship|deliver|sell|be sold|be shipped|be delivered)|禁售/,
  /all sku unsaleable|unsaleable|no sku (?:is )?available|all skus? (?:are )?(?:unavailable|out of stock|unsaleable)/,
  /sold out|out of stock|stock (?:is )?(?:empty|zero|0)|no stock/,
  /cannot (?:be )?(?:ship(?:ped)?|deliver(?:ed)?|sold) to|can't (?:be )?(?:ship(?:ped)?|deliver(?:ed)?|sold) to|does not ship to|doesn't ship to|not shippable|does not deliver to|doesn't deliver to|not available for delivery|unavailable for delivery|no delivery (?:available )?to/,
  /off shelf|off the shelf|offline|off sale|not on sale|not onselling|not on selling|delisted|has been (?:removed|deleted)|(?:product|item) (?:is )?(?:unavailable|not available)|no longer available/,
];

function unavailableText(text: string): boolean {
  const t = String(text ?? "").toLowerCase();
  if (!t.trim()) return false;
  return UNAVAILABLE_PATTERNS.some((re) => re.test(t));
}

function asRecord(value: unknown): Record<string, any> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number.parseFloat(value.replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function hasErrorValue(value: unknown): boolean {
  if (value == null) return false;
  const text = String(value).trim();
  if (!text) return false;
  return !SUCCESS_CODES.has(text.toLowerCase());
}

/** Flatten an AliExpress error (AliExpressApiError, error_response, etc.) to text. */
function errorTextFrom(err: any): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (typeof err !== "object") return String(err);
  const parts = [
    err.code,
    err.subCode,
    err.sub_code,
    err.name === "AliExpressApiError" ? "" : err.name,
    err.message,
    err.subMsg,
    err.sub_msg,
    err.msg,
    err.error_code,
    err.errorCode,
    err.error_message,
    err.errorMessage,
    err.error_msg,
    err.errorMsg,
    err.error_description,
    typeof err.error === "string" ? err.error : "",
  ];
  return parts
    .filter((part) => part != null && String(part).trim() !== "")
    .map(String)
    .join(" ");
}

export function classifyAvailabilityError(err: any): AvailabilityResult {
  const text = errorTextFrom(err);
  if (unavailableText(text)) {
    return {
      status: "UNAVAILABLE",
      reason: text.slice(0, 300),
    };
  }
  return {
    status: "UNVERIFIED",
    reason: text ? text.slice(0, 300) : "Availability check failed",
  };
}

function unwrapResult(resp: Record<string, any>): Record<string, any> | null {
  const candidates = [
    resp.result,
    resp.data,
    resp.ae_item_base_info_dto ? resp : null,
  ];
  for (const candidate of candidates) {
    const record = asRecord(candidate);
    if (record) return record;
  }
  return null;
}

function extractSkus(result: Record<string, any>): Record<string, any>[] {
  const candidates = [
    result.ae_item_sku_info_dtos,
    result.ae_item_sku_info_d_t_o,
    result.ae_op_aeos_product_sku_dto_list,
    result.aeop_ae_product_s_k_us,
    result.skus,
  ];
  for (const node of candidates) {
    if (node == null) continue;
    if (Array.isArray(node)) {
      return node.filter((item): item is Record<string, any> => !!asRecord(item));
    }
    const record = asRecord(node);
    if (record) {
      for (const key of [
        "ae_item_sku_info_d_t_o",
        "ae_item_sku_info_dto",
        "aeop_ae_product_sku",
        "sku",
      ]) {
        const inner = record[key];
        if (Array.isArray(inner)) {
          return inner.filter(
            (item): item is Record<string, any> => !!asRecord(item),
          );
        }
        if (asRecord(inner)) return [asRecord(inner)!];
      }
      if (
        "sku_id" in record ||
        "id" in record ||
        "sku_available_stock" in record ||
        "sku_stock" in record
      ) {
        return [record];
      }
    }
  }
  const single = asRecord(result.ae_item_sku_info_dto);
  return single ? [single] : [];
}

type SkuStockSummary = {
  hasStockInfo: boolean;
  maxStock: number;
  availableStock: number | null;
};

function summarizeSkuStock(skus: Record<string, any>[]): SkuStockSummary {
  if (!skus.length) {
    return { hasStockInfo: false, maxStock: 0, availableStock: null };
  }
  let knownSkus = 0;
  let maxStock = 0;
  let total = 0;
  let totalKnown = false;

  for (const sku of skus) {
    const rawAvailable =
      sku.sku_available_stock ??
      sku.skuAvailableStock ??
      sku.s_ku_available_stock ??
      sku.ipm_sku_stock ??
      sku.ipmSkuStock;
    const qty = toNumber(rawAvailable);
    const stockFlag = sku.sku_stock ?? sku.skuStock;

    if (qty != null) {
      knownSkus++;
      if (qty > maxStock) maxStock = qty;
      if (qty > 0) {
        total += qty;
        totalKnown = true;
      }
    } else if (typeof stockFlag === "boolean") {
      knownSkus++;
      if (stockFlag) {
        maxStock = Math.max(maxStock, 1);
        totalKnown = true;
      }
    } else if (stockFlag != null) {
      const flagNum = toNumber(stockFlag);
      if (flagNum != null) {
        knownSkus++;
        if (flagNum > maxStock) maxStock = flagNum;
        if (flagNum > 0) {
          total += flagNum;
          totalKnown = true;
        }
      }
    }
  }

  return {
    hasStockInfo: knownSkus === skus.length && knownSkus > 0,
    maxStock,
    availableStock: totalKnown ? total : null,
  };
}

/**
 * Classify an `aliexpress.ds.product.get` response for a destination country.
 * Never returns AVAILABLE without positive destination delivery evidence.
 */
export function classifyProductAvailabilityResponse(
  response: any,
  destinationCountry: string,
): AvailabilityResult {
  const country = String(destinationCountry ?? "").trim().toUpperCase();
  const root = asRecord(response);
  if (!root) {
    return { status: "UNVERIFIED", reason: "Empty AliExpress response" };
  }
  if (root.error_response) {
    return classifyAvailabilityError(root.error_response);
  }

  const responseKey =
    Object.keys(root).find((key) => /product_get_response$/i.test(key)) ??
    Object.keys(root).find((key) => /_response$/i.test(key));
  const resp = asRecord(responseKey ? root[responseKey] : root) ?? root;
  if (resp.error_response) {
    return classifyAvailabilityError(resp.error_response);
  }

  const codeRaw = resp.rsp_code ?? resp.code;
  const code = codeRaw == null ? "" : String(codeRaw).trim();
  const explicitFailure =
    hasErrorValue(codeRaw) || resp.success === false || resp.is_success === false;

  if (explicitFailure || resp.error_code || resp.errorCode) {
    return classifyAvailabilityError({
      code: codeRaw,
      msg: resp.msg ?? resp.message ?? resp.rsp_msg,
      subCode: resp.sub_code ?? resp.subCode,
      subMsg: resp.sub_msg ?? resp.subMsg,
      error_code: resp.error_code ?? resp.errorCode,
      error_message: resp.error_message ?? resp.errorMessage ?? resp.error_msg ?? resp.errorMsg,
      message: resp.rsp_msg,
    });
  }
  if (code && !SUCCESS_CODES.has(code.toLowerCase())) {
    return classifyAvailabilityError({
      code,
      msg: resp.msg ?? resp.message ?? resp.rsp_msg,
      subCode: resp.sub_code,
      subMsg: resp.sub_msg,
    });
  }

  const result = unwrapResult(resp);
  if (!result || Object.keys(result).length === 0) {
    return {
      status: "UNVERIFIED",
      reason: "AliExpress returned an empty product response",
    };
  }

  if (
    result.success === false ||
    result.is_success === false ||
    hasErrorValue(result.error_code ?? result.errorCode)
  ) {
    return classifyAvailabilityError(result);
  }

  const base =
    asRecord(
      result.ae_item_base_info_dto ??
        result.ae_item_base_info ??
        result.ae_item_base_info_d_t_o ??
        result.baseInfo,
    ) ?? null;
  const skus = extractSkus(result);
  const logistics =
    asRecord(
      result.logistics_info_dto ??
        result.logistics_info ??
        result.logisticsInfo,
    ) ?? null;

  if (!base && !skus.length && !logistics) {
    return {
      status: "UNVERIFIED",
      reason: "AliExpress did not return product detail fields",
    };
  }

  const statusRaw =
    base?.product_status_type ??
    base?.productStatusType ??
    result.product_status_type ??
    result.productStatusType;
  const statusText =
    statusRaw == null ? "" : String(statusRaw).trim();
  const statusNorm = statusText.toLowerCase().replace(/[\s_-]+/g, "");

  if (!statusNorm) {
    return {
      status: "UNVERIFIED",
      reason: "Product status was missing from AliExpress response",
      productStatusType: statusText || null,
    };
  }
  if (OFF_SALE_STATUS_PATTERN.test(statusNorm) || !ON_SALE_STATUSES.has(statusNorm)) {
    if (OFF_SALE_STATUS_PATTERN.test(statusNorm)) {
      return {
        status: "UNAVAILABLE",
        reason: `Product is not on sale (status: ${statusText})`,
        productStatusType: statusText,
      };
    }
    return {
      status: "UNVERIFIED",
      reason: `Unrecognised product status from AliExpress: ${statusText}`,
      productStatusType: statusText,
    };
  }

  if (!logistics) {
    return {
      status: "UNVERIFIED",
      reason: "AliExpress did not return delivery information for the destination",
      productStatusType: statusText,
    };
  }

  const logisticsCountry = logistics.ship_to_country ?? logistics.shipToCountry;
  const normalizedLogisticsCountry =
    logisticsCountry == null ? "" : String(logisticsCountry).trim().toUpperCase();
  if (!normalizedLogisticsCountry) {
    return {
      status: "UNVERIFIED",
      reason: `AliExpress did not confirm the delivery destination for ${country}`,
      productStatusType: statusText,
    };
  }
  if (normalizedLogisticsCountry !== country) {
    return {
      status: "UNVERIFIED",
      reason: `AliExpress returned delivery information for ${String(logisticsCountry)}, not ${country}`,
      productStatusType: statusText,
    };
  }

  const deliveryTime = toNumber(
    logistics.delivery_time ?? logistics.deliveryTime,
  );
  if (deliveryTime == null) {
    return {
      status: "UNVERIFIED",
      reason: `AliExpress did not return a delivery time for ${country}`,
      productStatusType: statusText,
    };
  }
  if (deliveryTime <= 0) {
    return {
      status: "UNAVAILABLE",
      reason: `No delivery available to ${country}`,
      productStatusType: statusText,
      deliveryTime,
    };
  }

  const stock = summarizeSkuStock(skus);
  if (stock.hasStockInfo && stock.maxStock <= 0) {
    return {
      status: "UNAVAILABLE",
      reason: "All SKUs are out of stock",
      productStatusType: statusText,
      deliveryTime,
      availableStock: 0,
    };
  }

  return {
    status: "AVAILABLE",
    reason: `Delivery to ${country} confirmed by AliExpress`,
    productStatusType: statusText,
    deliveryTime,
    availableStock: stock.availableStock,
  };
}
