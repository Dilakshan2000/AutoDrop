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
  importedAt?: string | null;
  importedById?: string | null;
  importJobId?: string | null;
  id?: string;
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
  checkedCount?: number;
  availableCount?: number;
  unavailableCount?: number;
  unverifiedCount?: number;
  skippedCount?: number;
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
};

export type ImportJobSummary = {
  id: string;
  keyword?: string | null;
  categoryName?: string | null;
  destinationCountry?: string | null;
  requestedCount: number;
  retrievedCount: number;
  processedCount: number;
  importedCount: number;
  duplicateCount: number;
  failedCount: number;
  checkedCount?: number;
  availableCount?: number;
  unavailableCount?: number;
  unverifiedCount?: number;
  skippedCount?: number;
  filters?: string | null;
  status: string;
  createdAt: string;
  completedAt?: string | null;
  errorMessage?: string | null;
  /** products currently stored for this batch */
  productCount?: number;
};

export type DestinationCountry = {
  code: string;
  name: string;
  flag: string;
};

export type DestinationCountrySettings = {
  destinationCountry: string;
  country: DestinationCountry;
  saved: boolean;
  isDefault: boolean;
  defaultCountry: string;
  countries: DestinationCountry[];
};

export type Category = {
  id: string;
  categoryId: string;
  categoryName: string;
  parentId?: string | null;
  level?: number | null;
  isLeaf: boolean;
  cachedAt: string;
};

export type DashboardStats = {
  stats: {
    totalProducts: number;
    totalImported: number;
    totalExported: number;
    freeShippingProducts: number;
    avgRating: number;
    avgPrice: number;
    successfulApiRequests: number;
    failedApiRequests: number;
  };
  recentImports: ImportJobSummary[];
  ratingDistribution: { rating: number; count: number }[];
};

export type ExportLog = {
  id: string;
  filename: string;
  productCount: number;
  exportedAt: string;
  importJob?: { id: string; keyword?: string | null } | null;
};

export type SystemLog = {
  id: string;
  level: string;
  message: string;
  source?: string | null;
  createdAt: string;
  userId?: string | null;
};

export type User = {
  id: string;
  email: string;
  name?: string | null;
  role: string;
};

export type ApiConfig = {
  configured: boolean;
  id?: string;
  appKey?: string;
  appSecretSet?: boolean;
  accessTokenSet?: boolean;
  refreshTokenSet?: boolean;
  isAuthorized?: boolean;
  apiStatus?: string;
  lastSuccessfulRequest?: string | null;
  tokenExpiresAt?: string | null;
  refreshExpiresAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  // AliExpress connection status (from /auth/aliexpress/status)
  state?:
    | "not_configured"
    | "not_authorized"
    | "authorized"
    | "expired"
    | "refresh_failed"
    | "connection_failed";
  message?: string;
};
