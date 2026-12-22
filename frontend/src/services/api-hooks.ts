import {
  useQuery,
  useMutation,
  useQueryClient,
  UseQueryOptions,
} from "@tanstack/react-query";
import { api } from "@/services/api";
import type {
  AliExpressProduct,
  ProductSearchFilters,
  PaginatedSearchResult,
  ImportJobSummary,
  DestinationCountrySettings,
  Category,
  DashboardStats,
  ExportLog,
  SystemLog,
  User,
  ApiConfig,
} from "@/types";

// ------------------------------------------------------------
// Auth
// ------------------------------------------------------------
export type RegisterInput = { email: string; password: string; name?: string };
export type LoginInput = { email: string; password: string };

export function useMe(options?: UseQueryOptions<{ user: User }>) {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const { data } = await api.get<{ user: User }>("/auth/me");
      return data;
    },
    retry: false,
    ...options,
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: RegisterInput) => {
      const { data } = await api.post("/auth/register", input);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(["me"], data);
    },
  });
}

export function useLogin() {
  return useMutation({
    mutationFn: async (input: LoginInput) => {
      const { data } = await api.post("/auth/login", input);
      return data;
    },
  });
}

export function useLogout() {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/auth/logout");
      localStorage.removeItem("ali_ds_token");
      return data;
    },
  });
}

export function useRefresh() {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/auth/refresh");
      return data;
    },
  });
}

// ------------------------------------------------------------
// AliExpress OAuth
// ------------------------------------------------------------
export type AliExpressAuthorizeInput = { appKey: string };
export type AliExpressAuthorizeOutput = { authorizeUrl: string; state: string };

export function useAliExpressAuthorizeUrl() {
  return useMutation({
    mutationFn: async (input: AliExpressAuthorizeInput) => {
      const { data } = await api.post<AliExpressAuthorizeOutput>(
        "/auth/aliexpress/url",
        input,
      );
      return data;
    },
  });
}

// ------------------------------------------------------------
// AliExpress Connection Status
// ------------------------------------------------------------
export type AliExpressStatus = {
  state:
    | "not_configured"
    | "not_authorized"
    | "authorized"
    | "expired"
    | "refresh_failed"
    | "connection_failed";
  message: string;
  configured: boolean;
  appKey?: string;
  isAuthorized?: boolean;
  apiStatus?: string;
  tokenExpiresAt?: string | null;
  refreshExpiresAt?: string | null;
  lastSuccessfulRequest?: string | null;
};

export function useAliExpressStatus() {
  return useQuery({
    queryKey: ["aliexpress", "status"],
    queryFn: async () => {
      const { data } = await api.get<AliExpressStatus>(
        "/auth/aliexpress/status",
      );
      return data;
    },
    // Poll every 30 seconds to keep status fresh
    refetchInterval: 30_000,
  });
}

export function useRefreshAliExpressToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<{
        ok: boolean;
        message?: string;
        error?: string;
      }>("/auth/aliexpress/refresh");
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["aliexpress", "status"] });
      qc.invalidateQueries({ queryKey: ["apiConfig"] });
    },
  });
}

// ------------------------------------------------------------
// API Settings
// ------------------------------------------------------------
export type SaveApiConfigInput = {
  appKey: string;
  appSecret?: string;
  accessToken?: string;
  refreshToken?: string;
};

export function useApiConfig() {
  return useQuery({
    queryKey: ["apiConfig"],
    queryFn: async () => {
      const { data } = await api.get<ApiConfig>("/settings/api");
      return data;
    },
  });
}

export function useSaveApiConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveApiConfigInput) => {
      const { data } = await api.post<ApiConfig>("/settings/api", input);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["apiConfig"] });
    },
  });
}

export function useTestApiConnection() {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<{
        ok: boolean;
        message?: string;
        error?: string;
      }>("/settings/api/test");
      return data;
    },
  });
}

// ------------------------------------------------------------
// Importer settings - destination country
// ------------------------------------------------------------
export function useDestinationCountry() {
  return useQuery({
    queryKey: ["settings", "importer", "destination-country"],
    queryFn: async () => {
      const { data } = await api.get<DestinationCountrySettings>(
        "/settings/importer",
      );
      return data;
    },
    staleTime: 0,
  });
}

export function useSaveDestinationCountry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { countryCode: string }) => {
      const { data } = await api.put<DestinationCountrySettings>(
        "/settings/destination-country",
        input,
      );
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(["settings", "importer", "destination-country"], data);
    },
  });
}

// ------------------------------------------------------------
// Products - Search
// ------------------------------------------------------------
export function useProductSearch(
  filters: ProductSearchFilters,
  enabled = true,
) {
  return useQuery({
    queryKey: ["products", "search", filters],
    queryFn: async () => {
      const { data } = await api.post<PaginatedSearchResult>(
        "/products/search",
        filters,
      );
      return data;
    },
    enabled: enabled && Boolean(filters.keyword),
  });
}

export type SearchProductResponse = PaginatedSearchResult;

// ------------------------------------------------------------
// Products - Import
// ------------------------------------------------------------
export type ImportProductsInput = {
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
  requestedCount?: number;
};

export type ImportProductsOutput = { jobId: string; status: string };

export function useImportProducts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ImportProductsInput) => {
      const { data } = await api.post<ImportProductsOutput>(
        "/products/import",
        input,
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products", "import-jobs"] });
      qc.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

// ------------------------------------------------------------
// Products - Import Jobs
// ------------------------------------------------------------
export function useImportJobs(limit = 20, offset = 0) {
  return useQuery({
    queryKey: ["products", "import-jobs", limit, offset],
    queryFn: async () => {
      const { data } = await api.get<{
        jobs: ImportJobSummary[];
        total: number;
      }>("/products/jobs", {
        params: { limit, offset },
      });
      return data;
    },
    // keep the history table live while an import is running
    refetchInterval: (query) =>
      (
        query.state.data?.jobs?.some((j) =>
          ACTIVE_JOB_STATUSES.includes(j.status),
        )
      ) ?
        2000
      : false,
  });
}

export const ACTIVE_JOB_STATUSES = ["PENDING", "RUNNING"];

/**
 * Real-time progress of ONE import job: polls the lightweight endpoint every second
 * while the job is PENDING/RUNNING, and stops by itself once it has finished.
 */
export function useImportJobProgress(id: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["products", "import-progress", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data } = await api.get<ImportJobSummary>(`/products/jobs/${id}`, {
        params: { lite: 1 },
      });
      if (!ACTIVE_JOB_STATUSES.includes(data.status)) {
        // finished: refresh history, product lists and dashboard once
        qc.invalidateQueries({ queryKey: ["products"] });
        qc.invalidateQueries({ queryKey: ["dashboard"] });
      }
      return data;
    },
    refetchInterval: (query) =>
      (
        !query.state.data ||
        ACTIVE_JOB_STATUSES.includes(query.state.data.status)
      ) ?
        1000
      : false,
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
}

export function useRemoveDuplicates() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (dryRun: boolean) => {
      const { data } = await api.post<{ duplicates: number; deleted: number }>(
        "/products/dedupe",
        { dryRun },
      );
      return data;
    },
    onSuccess: (_d, dryRun) => {
      if (!dryRun) {
        qc.invalidateQueries({ queryKey: ["products"] });
        qc.invalidateQueries({ queryKey: ["dashboard"] });
      }
    },
  });
}

export function useImportJob(id: string, enabled = true) {
  return useQuery({
    queryKey: ["products", "import-job", id],
    queryFn: async () => {
      const { data } = await api.get<
        ImportJobSummary & { products: AliExpressProduct[] }
      >(`/products/jobs/${id}`);
      return data;
    },
    enabled: enabled && Boolean(id),
  });
}

export function useCancelImportJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.post<{ ok: boolean }>(
        `/products/jobs/${id}/cancel`,
      );
      return data;
    },
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["products", "import-jobs"] });
      qc.invalidateQueries({ queryKey: ["products", "import-job", id] });
    },
  });
}

// ------------------------------------------------------------
// Products - Imported Products (CRUD)
// ------------------------------------------------------------
export type GetProductsParams = {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  search?: string;
  category?: string;
  onlyImported?: boolean;
  importJobId?: string;
};

export type GetProductsResponse = {
  products: AliExpressProduct[];
  total: number;
  page: number;
  pageSize: number;
};

export function useProducts(params: GetProductsParams = {}) {
  return useQuery({
    queryKey: ["products", params],
    queryFn: async () => {
      const { data } = await api.get<GetProductsResponse>("/products", {
        params,
      });
      return data;
    },
  });
}

export function useProduct(id: string, enabled = true) {
  return useQuery({
    queryKey: ["products", id],
    queryFn: async () => {
      const { data } = await api.get<AliExpressProduct>(`/products/${id}`);
      return data;
    },
    enabled: enabled && Boolean(id),
  });
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete<{ ok: boolean }>(`/products/${id}`);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

export function useDeleteProducts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { data } = await api.delete<{ deleted: number }>("/products", {
        data: { ids },
      } as any);
      return data.deleted;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
    },
  });
}

export function useDeleteImportJobs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const { data } = await api.delete<{
        deletedJobs: number;
        deletedProducts: number;
        skipped: number;
      }>("/products/jobs", { data: { ids } } as any);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["export"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

// ------------------------------------------------------------
// CSV Export
// ------------------------------------------------------------
export type ExportInput = {
  ids?: string[];
  importJobId?: string;
  /** batches (import jobs) to include; an empty array is rejected by the server */
  importJobIds?: string[];
  columns?: string[];
};

export type ExportSummary = {
  totalScanned: number;
  uniqueProducts: number;
  duplicatesRemoved: number;
  exportedProducts: number;
  skippedNonJpg: number;
  unverifiedIdentity: number;
  invalidUrls: number;
  fileSize?: number;
};

export type ExportPreviewResponse = {
  preview: string;
  columns: string[];
  totalProducts: number;
  /** products left out because their image is not a JPG */
  skipped?: number;
  summary?: ExportSummary;
};

export type CleanExportJobStage =
  | "SCANNING"
  | "CHECKING_DUPLICATES"
  | "REMOVING_DUPLICATES"
  | "GENERATING_CSV"
  | "PREPARING_DOWNLOAD"
  | "COMPLETED"
  | "FAILED";

export type CleanExportJob = {
  id: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
  stage: CleanExportJobStage;
  stageLabel: string;
  processed: number;
  total?: number;
  progressPercent: number;
  summary?: ExportSummary;
  filename?: string;
  fileSize?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

function headerNumber(headers: any, name: string): number | undefined {
  const raw = headers?.[name] ?? headers?.[name.toLowerCase()];
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function summaryFromHeaders(headers: any): ExportSummary | undefined {
  const totalScanned = headerNumber(headers, "x-export-total-scanned");
  if (totalScanned == null) return undefined;
  const fileSize = headerNumber(headers, "x-export-file-size");
  return {
    totalScanned,
    uniqueProducts: headerNumber(headers, "x-export-unique-products") ?? 0,
    duplicatesRemoved:
      headerNumber(headers, "x-export-duplicates-removed") ?? 0,
    exportedProducts: headerNumber(headers, "x-export-exported-products") ?? 0,
    skippedNonJpg: headerNumber(headers, "x-export-skipped-non-jpg") ?? 0,
    unverifiedIdentity:
      headerNumber(headers, "x-export-unverified-identity") ?? 0,
    invalidUrls: headerNumber(headers, "x-export-invalid-urls") ?? 0,
    ...(fileSize != null ? { fileSize } : {}),
  };
}

/** Decode JSON error bodies returned by endpoints using responseType: "blob". */
async function decodeBlobError(error: any): Promise<never> {
  const data = error?.response?.data;
  if (data instanceof Blob) {
    try {
      const text = await data.text();
      error.response.data = JSON.parse(text);
    } catch {
      // keep the original error when the body is not JSON
    }
  }
  throw error;
}

export type ExportDownload = {
  blob: Blob;
  filename?: string;
  summary?: ExportSummary;
};

export function usePreviewExport() {
  return useMutation({
    mutationFn: async (input: ExportInput) => {
      const { data } = await api.post<ExportPreviewResponse>(
        "/export/preview",
        input,
      );
      return data;
    },
  });
}

export function useExportProducts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ExportInput): Promise<ExportDownload> => {
      try {
        const res = await api.post<Blob>("/export", input, {
          responseType: "blob",
        });
        const filename =
          (res.headers as any)?.["x-export-filename"] ?? undefined;
        return {
          blob: res.data,
          filename: typeof filename === "string" ? filename : undefined,
          summary: summaryFromHeaders(res.headers),
        };
      } catch (error) {
        return decodeBlobError(error);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["export", "logs"] });
    },
  });
}

export function useCreateCleanExportJob() {
  return useMutation({
    mutationFn: async (input: ExportInput) => {
      const { data } = await api.post<{
        jobId: string;
        status: "PENDING";
      }>("/export/jobs", input);
      return data;
    },
  });
}

export function useCleanExportJob(jobId: string | null) {
  return useQuery({
    queryKey: ["export", "job", jobId],
    queryFn: async () => {
      const { data } = await api.get<CleanExportJob>(`/export/jobs/${jobId}`);
      return data;
    },
    enabled: !!jobId,
    retry: false,
    refetchInterval: (query) => {
      const status = (query.state.data as CleanExportJob | undefined)?.status;
      return status === "COMPLETED" || status === "FAILED" ? false : 400;
    },
  });
}

export async function downloadCleanExportJob(
  jobId: string,
): Promise<ExportDownload> {
  try {
    const res = await api.get<Blob>(`/export/jobs/${jobId}/download`, {
      responseType: "blob",
    });
    const headers = res.headers as any;
    const filename = headers?.["x-export-filename"];
    return {
      blob: res.data,
      filename: typeof filename === "string" ? filename : undefined,
      summary: summaryFromHeaders(headers),
    };
  } catch (error) {
    return decodeBlobError(error);
  }
}

export function useExportLogs(limit = 50, offset = 0) {
  return useQuery({
    queryKey: ["export", "logs", limit, offset],
    queryFn: async () => {
      const { data } = await api.get<{ logs: ExportLog[]; total: number }>(
        "/export/logs",
        {
          params: { limit, offset },
        },
      );
      return data;
    },
  });
}

// ------------------------------------------------------------
// Categories
// ------------------------------------------------------------
export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await api.get<Category[]>("/categories");
      return data;
    },
  });
}

// ------------------------------------------------------------
// Dashboard Stats
// ------------------------------------------------------------
export function useDashboardStats() {
  return useQuery({
    queryKey: ["dashboard", "stats"],
    queryFn: async () => {
      const { data } = await api.get<DashboardStats>("/dashboard/stats");
      return data;
    },
  });
}

// ------------------------------------------------------------
// System Logs
// ------------------------------------------------------------
export type GetSystemLogsParams = {
  limit?: number;
  offset?: number;
  level?: string;
  source?: string;
};

export function useSystemLogs(params: GetSystemLogsParams = {}) {
  return useQuery({
    queryKey: ["logs", params],
    queryFn: async () => {
      const { data } = await api.get<{ logs: SystemLog[]; total: number }>(
        "/logs",
        { params },
      );
      return data;
    },
  });
}
