export const LogLevel = {
  INFO: "INFO",
  WARN: "WARN",
  ERROR: "ERROR",
  DEBUG: "DEBUG",
} as const;
export type LogLevel = (typeof LogLevel)[keyof typeof LogLevel];

export type AliExpressProduct = {
  productId: string;
  productTitle?: string | null;
  productUrl?: string | null;
  productImage?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  supplierPrice?: number | null;
  shippingPrice?: number | null;
  totalCost?: number | null;
  currency?: string | null;
  productRating?: number | null;
  ordersCount?: string | null;
  shippingType?: string | null;
  shippingMethod?: string | null;
  destinationCountry?: string | null;
  estimatedDelivery?: string | null;
  availableStock?: number | null;
  variants?: any;
  specifications?: any;
  productDescription?: string | null;
};

export type ProductSearchFilters = {
  keyword?: string;
  categoryId?: string;
  categoryName?: string;
  shippingType?: "free" | "paid" | "any";
  minRating?: number;
  minPrice?: number;
  maxPrice?: number;
  minOrders?: number;
  destinationCountry?: string;
  currency?: string;
  pageSize?: number;
  pageIndex?: number;
  sort?: string;
  /** words that must NOT appear in the title (e.g. ["watch"]) */
  excludeKeywords?: string[];
  /** false = only the main noun of the keyword must match (default true = strict) */
  strictMatch?: boolean;
};

export type PaginatedSearchResult = {
  products: AliExpressProduct[];
  pageIndex: number;
  pageSize: number;
  totalCount: number;
  hasMore: boolean;
};

export type ImportProgress = {
  jobId: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  requestedCount: number;
  retrievedCount: number;
  processedCount: number;
  importedCount: number;
  duplicateCount: number;
  failedCount: number;
  destinationCountry?: string;
  destinationCountryName?: string;
  checkedCount: number;
  availableCount: number;
  unavailableCount: number;
  unverifiedCount: number;
  skippedCount: number;
  errorMessage?: string;
  startedAt?: Date;
  completedAt?: Date;
};

export type ImportJobSummary = {
  id: string;
  keyword?: string | null;
  categoryName?: string | null;
  destinationCountry?: string | null;
  requestedCount: number;
  importedCount: number;
  failedCount: number;
  checkedCount?: number;
  availableCount?: number;
  unavailableCount?: number;
  unverifiedCount?: number;
  skippedCount?: number;
  status: string;
  createdAt: Date;
  completedAt?: Date | null;
};
