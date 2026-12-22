import { describe, it, expect } from "vitest";
import {
  classifyAvailabilityError,
  classifyProductAvailabilityResponse,
} from "../services/availability";

function responseFixture({
  status = "onSelling",
  shipToCountry = "GB",
  deliveryTime = 5,
  skus = [{ sku_available_stock: 10 }],
}: {
  status?: string | null;
  shipToCountry?: string | null;
  deliveryTime?: number | string | null;
  skus?: any[];
} = {}) {
  return {
    aliexpress_ds_product_get_response: {
      rsp_code: "200",
      rsp_msg: "success",
      result: {
        ae_item_base_info_dto: {
          product_id: 1005000000000001,
          subject: "Test product",
          product_status_type: status,
        },
        logistics_info_dto:
          shipToCountry == null ?
            null
          : {
              ship_to_country: shipToCountry,
              delivery_time: deliveryTime,
            },
        ae_item_sku_info_dtos: { ae_item_sku_info_d_t_o: skus },
      },
    },
  };
}

describe("classifyProductAvailabilityResponse", () => {
  it("marks a live product with delivery evidence for the destination as AVAILABLE", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ shipToCountry: "GB", deliveryTime: 5 }),
      "GB",
    );
    expect(result.status).toBe("AVAILABLE");
    expect(result.deliveryTime).toBe(5);
    expect(result.availableStock).toBe(10);
    expect(result.productStatusType).toBe("onSelling");
  });

  it("matches destination country case-insensitively and accepts lowercase onselling", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({
        status: "onselling",
        shipToCountry: "us",
        deliveryTime: "7",
        skus: [{ sku_available_stock: "3" }],
      }),
      "US",
    );
    expect(result.status).toBe("AVAILABLE");
    expect(result.deliveryTime).toBe(7);
    expect(result.availableStock).toBe(3);
  });

  it("marks offline / off-shelf products as UNAVAILABLE", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ status: "offline" }),
      "GB",
    );
    expect(result.status).toBe("UNAVAILABLE");
    expect(result.reason).toMatch(/not on sale/i);
  });

  it("marks zero delivery lead time for the destination as UNAVAILABLE", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ deliveryTime: 0 }),
      "GB",
    );
    expect(result.status).toBe("UNAVAILABLE");
    expect(result.reason).toMatch(/No delivery available to GB/i);
  });

  it("marks all-zero SKU stock as UNAVAILABLE", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({
        skus: [
          { sku_available_stock: 0 },
          { sku_available_stock: 0, sku_stock: false },
        ],
      }),
      "GB",
    );
    expect(result.status).toBe("UNAVAILABLE");
    expect(result.reason).toMatch(/out of stock/i);
  });

  it("treats missing logistics info as UNVERIFIED, never AVAILABLE", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ shipToCountry: null }),
      "GB",
    );
    expect(result.status).toBe("UNVERIFIED");
    expect(result.reason).toMatch(/delivery information/i);
  });

  it("treats missing delivery time as UNVERIFIED", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ deliveryTime: null }),
      "GB",
    );
    expect(result.status).toBe("UNVERIFIED");
  });

  it("treats a missing ship_to_country as UNVERIFIED even when a delivery time is present", () => {
    const result = classifyProductAvailabilityResponse(
      {
        aliexpress_ds_product_get_response: {
          rsp_code: "200",
          result: {
            ae_item_base_info_dto: { product_status_type: "onSelling" },
            logistics_info_dto: { delivery_time: 7 },
            ae_item_sku_info_dtos: {
              ae_item_sku_info_d_t_o: [{ sku_available_stock: 5 }],
            },
          },
        },
      },
      "GB",
    );
    expect(result.status).toBe("UNVERIFIED");
    expect(result.reason).toMatch(/did not confirm the delivery destination/i);
  });

  it("accepts the documented DS product response fields (ipm_sku_stock / sku_stock)", () => {
    const result = classifyProductAvailabilityResponse(
      {
        aliexpress_ds_product_get_response: {
          rsp_code: "200",
          rsp_msg: "success",
          result: {
            ae_item_base_info_dto: { product_status_type: "onSelling" },
            logistics_info_dto: {
              delivery_time: 7,
              ship_to_country: "US",
            },
            ae_item_sku_info_dtos: {
              ae_item_sku_info_d_t_o: [
                { id: "sku-1", sku_stock: true, ipm_sku_stock: 1234 },
              ],
            },
          },
        },
      },
      "US",
    );
    expect(result.status).toBe("AVAILABLE");
    expect(result.availableStock).toBe(1234);
  });

  it("treats delivery info for a different country as UNVERIFIED", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ shipToCountry: "US" }),
      "GB",
    );
    expect(result.status).toBe("UNVERIFIED");
    expect(result.reason).toMatch(/US.*not GB/i);
  });

  it("treats missing product status as UNVERIFIED", () => {
    const result = classifyProductAvailabilityResponse(
      responseFixture({ status: null }),
      "GB",
    );
    expect(result.status).toBe("UNVERIFIED");
  });

  it("treats empty / malformed responses as UNVERIFIED", () => {
    expect(classifyProductAvailabilityResponse(null, "GB").status).toBe(
      "UNVERIFIED",
    );
    expect(classifyProductAvailabilityResponse({}, "GB").status).toBe(
      "UNVERIFIED",
    );
    expect(
      classifyProductAvailabilityResponse(
        { aliexpress_ds_product_get_response: { rsp_code: "200", result: {} } },
        "GB",
      ).status,
    ).toBe("UNVERIFIED");
  });

  it("classifies business errors with unsaleable / prohibited messages as UNAVAILABLE", () => {
    const prohibited = classifyProductAvailabilityResponse(
      {
        aliexpress_ds_product_get_response: {
          rsp_code: "400",
          rsp_msg: "SHIP_TO_COUNTRY_PROHIBITED",
        },
      },
      "GB",
    );
    expect(prohibited.status).toBe("UNAVAILABLE");

    const unsaleable = classifyProductAvailabilityResponse(
      {
        aliexpress_ds_product_get_response: {
          rsp_code: "400",
          rsp_msg: "All SKU Unsaleable",
        },
      },
      "GB",
    );
    expect(unsaleable.status).toBe("UNAVAILABLE");

    const notFound = classifyProductAvailabilityResponse(
      {
        aliexpress_ds_product_get_response: {
          rsp_code: "400",
          rsp_msg: "ITEM_ID_NOT_FOUND",
        },
      },
      "GB",
    );
    expect(notFound.status).toBe("UNAVAILABLE");

    const notAllowed = classifyProductAvailabilityResponse(
      {
        error_response: {
          code: "400",
          msg: "Item is not allowed to this country",
        },
      },
      "GB",
    );
    expect(notAllowed.status).toBe("UNAVAILABLE");
  });

  it("reports opaque failures as UNVERIFIED", () => {
    const result = classifyProductAvailabilityResponse(
      {
        aliexpress_ds_product_get_response: {
          rsp_code: "500",
          rsp_msg: "System Error",
        },
      },
      "GB",
    );
    expect(result.status).toBe("UNVERIFIED");
  });
});

describe("classifyAvailabilityError", () => {
  it("classifies explicit destination refusals as UNAVAILABLE", () => {
    expect(
      classifyAvailabilityError({
        name: "AliExpressApiError",
        code: "400",
        subCode: "SHIP_TO_COUNTRY_PROHIBITED",
        message: "Item is not allowed to this country",
      }).status,
    ).toBe("UNAVAILABLE");

    expect(
      classifyAvailabilityError({
        code: "400",
        message: "All SKU Unsaleable",
      }).status,
    ).toBe("UNAVAILABLE");

    expect(
      classifyAvailabilityError({
        code: "ITEM_ID_NOT_FOUND",
        message: "product not found",
      }).status,
    ).toBe("UNAVAILABLE");
  });

  it("classifies hyphenated item-not-found and country shipping refusal messages as UNAVAILABLE", () => {
    expect(
      classifyAvailabilityError({
        code: "400",
        subCode: "isv.item-not-found",
        message: "item-not-found",
      }).status,
    ).toBe("UNAVAILABLE");
    expect(
      classifyAvailabilityError({
        code: "400",
        message: "The product is not allowed to ship to your country",
      }).status,
    ).toBe("UNAVAILABLE");
  });

  it("classifies network/system/timeout errors as UNVERIFIED", () => {
    expect(
      classifyAvailabilityError(new Error("System Error")).status,
    ).toBe("UNVERIFIED");
    expect(
      classifyAvailabilityError({
        name: "AbortError",
        message: "The operation was aborted",
      }).status,
    ).toBe("UNVERIFIED");
    expect(
      classifyAvailabilityError({
        name: "AliExpressApiError",
        status: 429,
        message: "AliExpress rate limit exceeded. Please retry later.",
      }).status,
    ).toBe("UNVERIFIED");
  });
});
