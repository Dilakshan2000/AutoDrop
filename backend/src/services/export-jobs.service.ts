import crypto from "crypto";
import {
  assertExportHasRows,
  buildCleanExport,
  createExportLog,
  EXPORT_STAGE_LABELS,
  type ExportProgress,
  type ExportStage,
  type ExportSummary,
} from "./csv.service";

export type ExportJobStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
export type ExportJobStage = ExportStage | "COMPLETED" | "FAILED";

export type PublicExportJob = {
  id: string;
  status: ExportJobStatus;
  stage: ExportJobStage;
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

type InternalExportJob = {
  id: string;
  userId: string;
  importJobId?: string;
  scopeKey: string;
  status: ExportJobStatus;
  stage: ExportJobStage;
  stageLabel: string;
  processed: number;
  total?: number;
  progressPercent: number;
  summary?: ExportSummary;
  filename?: string;
  csv?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
};

const JOB_TTL_MS = 15 * 60 * 1000;
const MAX_JOBS = 100;
const jobs = new Map<string, InternalExportJob>();

const STAGE_LABELS: Record<ExportJobStage, string> = {
  ...EXPORT_STAGE_LABELS,
  COMPLETED: "Export ready",
  FAILED: "Export failed",
};

function cleanupJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs) {
    const finished = job.status === "COMPLETED" || job.status === "FAILED";
    if (finished && now - job.updatedAt > JOB_TTL_MS) {
      jobs.delete(id);
    }
  }
  if (jobs.size <= MAX_JOBS) return;
  const finishedJobs = [...jobs.values()]
    .filter((job) => job.status === "COMPLETED" || job.status === "FAILED")
    .sort((a, b) => a.updatedAt - b.updatedAt);
  while (jobs.size > MAX_JOBS && finishedJobs.length) {
    const oldest = finishedJobs.shift();
    if (oldest) jobs.delete(oldest.id);
  }
}

function applyProgress(job: InternalExportJob, progress: ExportProgress): void {
  job.stage = progress.stage;
  job.stageLabel = STAGE_LABELS[progress.stage];
  job.processed = progress.processed;
  job.total = progress.total;
  job.progressPercent = Math.max(
    job.progressPercent,
    Math.min(Math.max(progress.percent, 0), 99),
  );
  job.updatedAt = Date.now();
}

function toPublicJob(job: InternalExportJob): PublicExportJob {
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    stageLabel: job.stageLabel,
    processed: job.processed,
    ...(job.total != null ? { total: job.total } : {}),
    progressPercent: Math.round(job.progressPercent),
    ...(job.summary ? { summary: job.summary } : {}),
    ...(job.filename ? { filename: job.filename } : {}),
    ...(job.summary?.fileSize != null ? { fileSize: job.summary.fileSize } : {}),
    ...(job.error ? { error: job.error } : {}),
    createdAt: new Date(job.createdAt).toISOString(),
    updatedAt: new Date(job.updatedAt).toISOString(),
  };
}

async function runExportJob(
  job: InternalExportJob,
  input: { where: any; columns?: string[] },
): Promise<void> {
  try {
    job.status = "RUNNING";
    job.updatedAt = Date.now();

    const result = await buildCleanExport({
      where: input.where,
      columns: input.columns,
      generateCsv: true,
      onProgress: (progress) => applyProgress(job, progress),
    });
    assertExportHasRows(result);

    job.stage = "PREPARING_DOWNLOAD";
    job.stageLabel = STAGE_LABELS.PREPARING_DOWNLOAD;
    job.processed = result.summary.exportedProducts;
    job.total = result.summary.exportedProducts;
    job.progressPercent = 98;
    job.filename = result.filename;
    job.summary = result.summary;
    job.csv = result.csv;
    job.updatedAt = Date.now();

    await createExportLog({
      userId: job.userId,
      importJobId: job.importJobId,
      filename: result.filename,
      productCount: result.summary.exportedProducts,
      filePath: "",
      summary: result.summary,
    });

    job.status = "COMPLETED";
    job.stage = "COMPLETED";
    job.stageLabel = STAGE_LABELS.COMPLETED;
    job.progressPercent = 100;
    job.updatedAt = Date.now();
  } catch (err: any) {
    job.status = "FAILED";
    job.stage = "FAILED";
    job.stageLabel = STAGE_LABELS.FAILED;
    job.error = String(err?.message ?? err ?? "CSV export failed");
    job.updatedAt = Date.now();
  }
}

/** Deterministic description of what is being exported, for dedupe of concurrent jobs. */
function buildScopeKey(where: any, columns?: string[]): string {
  const normalize = (value: any): any => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      return Object.keys(value)
        .sort()
        .reduce<Record<string, any>>((acc, key) => {
          acc[key] = normalize(value[key]);
          return acc;
        }, {});
    }
    return value;
  };
  try {
    return JSON.stringify({
      where: normalize(where),
      columns: columns ? [...columns].sort() : null,
    });
  } catch {
    return `${JSON.stringify(where ?? null)}|${(columns ?? []).join(",")}`;
  }
}

export function createExportJob({
  userId,
  where,
  columns,
  importJobId,
}: {
  userId: string;
  where: any;
  columns?: string[];
  importJobId?: string;
}): { jobId: string } {
  cleanupJobs();
  const scopeKey = buildScopeKey(where, columns);
  // If the same user already started the same export and it is still running,
  // reuse that job instead of launching a duplicate scan.
  for (const existing of jobs.values()) {
    if (
      existing.userId === userId &&
      existing.scopeKey === scopeKey &&
      (existing.status === "PENDING" || existing.status === "RUNNING")
    ) {
      return { jobId: existing.id };
    }
  }
  const id = crypto.randomUUID();
  const now = Date.now();
  const job: InternalExportJob = {
    id,
    userId,
    importJobId,
    scopeKey,
    status: "PENDING",
    stage: "SCANNING",
    stageLabel: STAGE_LABELS.SCANNING,
    processed: 0,
    progressPercent: 0,
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(id, job);
  void runExportJob(job, { where, columns });
  return { jobId: id };
}

export function getExportJob(
  userId: string,
  jobId: string,
): PublicExportJob | null {
  cleanupJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return null;
  return toPublicJob(job);
}

export type ExportJobDownload =
  | { status: "not_found" }
  | { status: "processing" }
  | { status: "failed"; error: string }
  | {
      status: "ready";
      csv: string;
      filename: string;
      summary: ExportSummary;
    };

export function getExportJobDownload(
  userId: string,
  jobId: string,
): ExportJobDownload {
  cleanupJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return { status: "not_found" };
  if (job.status === "FAILED") {
    return { status: "failed", error: job.error ?? "Export failed" };
  }
  if (job.status !== "COMPLETED" || !job.csv || !job.filename || !job.summary) {
    return { status: "processing" };
  }
  return {
    status: "ready",
    csv: job.csv,
    filename: job.filename,
    summary: job.summary,
  };
}

/** Test helper: drop all in-memory export jobs. */
export function clearExportJobsForTests(): void {
  jobs.clear();
}
