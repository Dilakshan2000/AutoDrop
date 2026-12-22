"use client";

import * as React from "react";
import {
  usePreviewExport,
  useExportProducts,
  useExportLogs,
  useImportJobs,
  useDeleteImportJobs,
  useCreateCleanExportJob,
  useCleanExportJob,
  downloadCleanExportJob,
  type ExportSummary,
} from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "@/components/ui/status-badge";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  FileSpreadsheet,
  Download,
  RefreshCw,
  Clock,
  ExternalLink,
  Trash2,
  Layers,
  Columns3,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldCheck,
} from "lucide-react";

const COLUMNS = [
  { key: "name", label: "Name" },
  { key: "supplier", label: "Supplier" },
  { key: "supplierLink", label: "Supplier Link" },
  { key: "ebayLink", label: "eBay Link" },
  { key: "image", label: "Image" },
] as const;

type ColumnKey = (typeof COLUMNS)[number]["key"];

export function CSVExportsPage() {
  const { toast } = useToast();
  const [selectedColumns, setSelectedColumns] = React.useState<ColumnKey[]>(
    COLUMNS.map((c) => c.key),
  );
  const [preview, setPreview] = React.useState<string | null>(null);
  const [previewSummary, setPreviewSummary] =
    React.useState<ExportSummary | null>(null);
  const [totalProducts, setTotalProducts] = React.useState(0);
  const [skippedProducts, setSkippedProducts] = React.useState(0);
  const [isPreviewing, setIsPreviewing] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);
  const [exportJobId, setExportJobId] = React.useState<string | null>(null);
  const [exportSummary, setExportSummary] =
    React.useState<ExportSummary | null>(null);
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [completedJobId, setCompletedJobId] = React.useState<string | null>(
    null,
  );
  const [completedFilename, setCompletedFilename] = React.useState<
    string | null
  >(null);
  const [isDownloading, setIsDownloading] = React.useState(false);
  const exportLockRef = React.useRef(false);
  const downloadedJobRef = React.useRef<string | null>(null);

  const { mutate: previewExport, isPending: previewPending } =
    usePreviewExport();
  const { mutate: exportProducts, isPending: exportPending } =
    useExportProducts();
  const {
    mutate: createCleanExport,
    isPending: creatingCleanExport,
  } = useCreateCleanExportJob();
  const {
    data: exportJob,
    isError: exportJobIsError,
    error: exportJobQueryError,
  } = useCleanExportJob(exportJobId);
  const {
    data: logs,
    isPending: logsPending,
    refetch: refetchLogs,
  } = useExportLogs(20, 0);
  const {
    data: jobsData,
    isPending: jobsPending,
    refetch: refetchJobs,
  } = useImportJobs(100, 0);
  const { mutate: deleteJobs, isPending: deleting } = useDeleteImportJobs();

  const jobs = jobsData?.jobs ?? [];
  const [selectedJobIds, setSelectedJobIds] = React.useState<string[]>([]);
  const selectedJobs = jobs.filter((j) => selectedJobIds.includes(j.id));
  const selectedProductTotal = selectedJobs.reduce(
    (n, j) => n + (j.productCount ?? 0),
    0,
  );

  const clearPreview = () => {
    setPreview(null);
    setPreviewSummary(null);
    setTotalProducts(0);
    setSkippedProducts(0);
  };

  const triggerDownload = React.useCallback((blob: Blob, filename?: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      filename ||
      `aliexpress_products_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const toggleJob = (id: string) => {
    if (isExporting) return;
    setSelectedJobIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    clearPreview();
  };

  const allSelected = jobs.length > 0 && selectedJobIds.length === jobs.length;
  const toggleAllJobs = () => {
    if (isExporting) return;
    setSelectedJobIds(allSelected ? [] : jobs.map((j) => j.id));
    clearPreview();
  };

  const handleDeleteSelected = () => {
    if (!selectedJobIds.length || isExporting) return;
    const ok = window.confirm(
      `Delete ${selectedJobIds.length} batch(es) and their ${selectedProductTotal} imported product(s) permanently? This cannot be undone.`,
    );
    if (!ok) return;
    deleteJobs(selectedJobIds, {
      onSuccess: (r) => {
        toast({
          title: "Batches deleted",
          description:
            `${r.deletedJobs} batch(es) and ${r.deletedProducts} product(s) removed.` +
            (r.skipped ?
              ` ${r.skipped} running batch(es) were skipped - cancel them first.`
            : ""),
        });
        setSelectedJobIds([]);
        clearPreview();
      },
      onError: (err) =>
        toast({
          title: "Delete failed",
          description: extractErrorMessage(err),
          variant: "destructive",
        }),
    });
  };

  const toggleColumn = (key: ColumnKey) => {
    if (isExporting) return;
    setSelectedColumns((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handlePreview = () => {
    if (exportLockRef.current) return;
    setIsPreviewing(true);
    previewExport(
      { columns: selectedColumns, importJobIds: selectedJobIds },
      {
        onSuccess: (data) => {
          setPreview(data.preview);
          setPreviewSummary(data.summary ?? null);
          setTotalProducts(data.totalProducts);
          setSkippedProducts(data.skipped ?? 0);
          setIsPreviewing(false);
        },
        onError: (err) => {
          toast({
            title: "Preview failed",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
          setIsPreviewing(false);
        },
      },
    );
  };

  /** Existing direct download action (server now also returns a deduplicated CSV). */
  const handleExport = () => {
    if (exportLockRef.current) return;
    exportLockRef.current = true;
    setExportError(null);
    setExportSummary(null);
    setCompletedJobId(null);
    setCompletedFilename(null);
    setExportJobId(null);
    setIsExporting(true);
    exportProducts(
      { columns: selectedColumns, importJobIds: selectedJobIds },
      {
        onSuccess: ({ blob, filename }) => {
          triggerDownload(blob, filename);
          exportLockRef.current = false;
          setIsExporting(false);
          toast({
            title: "Export complete",
            description: "CSV file downloaded.",
          });
        },
        onError: (err) => {
          exportLockRef.current = false;
          setIsExporting(false);
          toast({
            title: "Export failed",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
        },
      },
    );
  };

  /** Full-dataset scan + duplicate removal with live progress and summary. */
  const handleExportCleanCsv = () => {
    if (
      exportLockRef.current ||
      isExporting ||
      creatingCleanExport ||
      selectedJobIds.length === 0
    ) {
      return;
    }
    exportLockRef.current = true;
    setIsExporting(true);
    setExportError(null);
    setExportSummary(null);
    setCompletedJobId(null);
    setCompletedFilename(null);
    setExportJobId(null);
    downloadedJobRef.current = null;

    createCleanExport(
      { columns: selectedColumns, importJobIds: selectedJobIds },
      {
        onSuccess: ({ jobId }) => {
          setExportJobId(jobId);
        },
        onError: (err) => {
          const message = extractErrorMessage(err);
          exportLockRef.current = false;
          setIsExporting(false);
          setExportError(message);
          toast({
            title: "Export failed",
            description: message,
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleDownloadCompleted = async () => {
    if (!completedJobId || isDownloading) return;
    setIsDownloading(true);
    try {
      const download = await downloadCleanExportJob(completedJobId);
      triggerDownload(download.blob, download.filename ?? completedFilename ?? undefined);
      toast({
        title: "Download started",
        description: "Your clean CSV is downloading.",
      });
    } catch (err) {
      toast({
        title: "Download failed",
        description: extractErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setIsDownloading(false);
    }
  };

  // React to export job progress: auto-download once the clean CSV is ready.
  React.useEffect(() => {
    if (!exportJobId) return;

    if (exportJobIsError) {
      if (exportLockRef.current) {
        const message = extractErrorMessage(exportJobQueryError);
        exportLockRef.current = false;
        setIsExporting(false);
        setExportError(message);
        setExportJobId(null);
        toast({
          title: "Export failed",
          description: message,
          variant: "destructive",
        });
      }
      return;
    }

    if (!exportJob) return;

    if (exportJob.status === "FAILED") {
      if (exportLockRef.current) {
        const message = exportJob.error ?? "CSV export failed";
        exportLockRef.current = false;
        setIsExporting(false);
        setExportError(message);
        toast({
          title: "Export failed",
          description: message,
          variant: "destructive",
        });
      }
      return;
    }

    if (
      exportJob.status === "COMPLETED" &&
      downloadedJobRef.current !== exportJobId
    ) {
      downloadedJobRef.current = exportJobId;
      const jobId = exportJobId;
      void (async () => {
        try {
          const download = await downloadCleanExportJob(jobId);
          triggerDownload(
            download.blob,
            download.filename ?? exportJob.filename,
          );
          setExportSummary(
            download.summary ?? exportJob.summary ?? null,
          );
          setCompletedJobId(jobId);
          setCompletedFilename(
            download.filename ?? exportJob.filename ?? null,
          );
          setExportError(null);
          exportLockRef.current = false;
          setIsExporting(false);
          refetchLogs();
          toast({
            title: "Export complete",
            description:
              "Duplicate check completed. Your clean CSV is ready.",
          });
        } catch (err) {
          const message = extractErrorMessage(err);
          exportLockRef.current = false;
          setIsExporting(false);
          setExportError(message);
          toast({
            title: "Download failed",
            description: message,
            variant: "destructive",
          });
        }
      })();
    }
  }, [
    exportJob,
    exportJobId,
    exportJobIsError,
    exportJobQueryError,
    refetchLogs,
    toast,
    triggerDownload,
  ]);

  const activeStageLabel =
    exportJob?.status === "COMPLETED" ?
      "Preparing download..."
    : exportJob?.stageLabel ?? "Scanning products...";
  const showProgress =
    typeof exportJob?.total === "number" && exportJob.total > 0;
  const summaryFileSize = formatBytes(exportSummary?.fileSize);

  return (
    <div className='space-y-6'>
      <PageHeader
        title='CSV Exports'
        description='Pick the import batches you want, then preview and export them to CSV.'
        actions={
          <Button
            variant='outline'
            onClick={() => {
              refetchJobs();
              refetchLogs();
            }}
            size='sm'>
            <RefreshCw className='mr-2 h-4 w-4' /> Refresh
          </Button>
        }
      />

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-12'>
        {/* Column selector + actions */}
        <div className='space-y-6 lg:col-span-4'>
          <Card className='flex flex-col overflow-hidden'>
            <CardHeader className='border-b border-border'>
              <div className='flex items-center justify-between gap-2'>
                <CardTitle className='flex items-center gap-2'>
                  <span className='flex h-7 w-7 items-center justify-center rounded-md bg-ali-soft text-ali-text'>
                    <Layers className='h-4 w-4' aria-hidden='true' />
                  </span>
                  Batches
                </CardTitle>
                <label className='flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground'>
                  <input
                    type='checkbox'
                    checked={allSelected}
                    onChange={toggleAllJobs}
                    disabled={isExporting}
                    className='h-4 w-4 cursor-pointer rounded border-border-strong accent-primary disabled:cursor-not-allowed'
                  />
                  Select all
                </label>
              </div>
              <CardDescription>
                Only the selected batches are exported. Delete batches you don't
                want.
              </CardDescription>
            </CardHeader>
            <CardContent className='scrollbar-thin max-h-80 space-y-1 overflow-y-auto p-3'>
              {jobsPending ?
                <div className='space-y-2 p-1'>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className='h-12 w-full animate-pulse rounded-lg bg-muted'
                    />
                  ))}
                </div>
              : jobs.length === 0 ?
                <div className='flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground'>
                  <FileSpreadsheet
                    className='h-7 w-7 opacity-40'
                    aria-hidden='true'
                  />
                  No batches yet. Import products first.
                </div>
              : jobs.map((job) => {
                  const checked = selectedJobIds.includes(job.id);
                  return (
                    <label
                      key={job.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors duration-150 ${
                        checked ?
                          "border-primary/40 bg-primary/5"
                        : "border-transparent hover:bg-accent"
                      }`}>
                      <input
                        type='checkbox'
                        checked={checked}
                        onChange={() => toggleJob(job.id)}
                        disabled={isExporting}
                        className='mt-0.5 h-4 w-4 cursor-pointer rounded border-border-strong accent-primary disabled:cursor-not-allowed'
                      />
                      <span className='min-w-0 flex-1'>
                        <span className='flex items-center justify-between gap-2'>
                          <span className='truncate text-sm font-medium text-foreground'>
                            {job.keyword || job.categoryName || "Untitled batch"}
                          </span>
                          <StatusBadge status={job.status} />
                        </span>
                        <span className='mt-1 block text-xs text-muted-foreground'>
                          {new Date(job.createdAt).toLocaleString()} ·{" "}
                          <span className='font-medium text-foreground'>
                            {job.productCount ?? 0}
                          </span>{" "}
                          products
                        </span>
                      </span>
                    </label>
                  );
                })
              }
            </CardContent>
            <CardFooter className='sticky bottom-0 flex items-center justify-between gap-2 border-t border-border bg-card'>
              <span className='text-xs text-muted-foreground'>
                <span className='font-semibold text-foreground'>
                  {selectedJobIds.length}
                </span>{" "}
                selected ·{" "}
                <span className='font-semibold text-foreground'>
                  {selectedProductTotal}
                </span>{" "}
                products
              </span>
              <Button
                variant='outline'
                size='sm'
                onClick={handleDeleteSelected}
                disabled={!selectedJobIds.length || deleting || isExporting}
                className='text-danger-text hover:border-danger/40 hover:bg-danger-soft hover:text-danger-text'>
                <Trash2 className='mr-1 h-4 w-4' />{" "}
                {deleting ? "Deleting..." : "Delete selected"}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-info-soft text-info-text'>
                  <Columns3 className='h-4 w-4' aria-hidden='true' />
                </span>
                Columns
              </CardTitle>
              <CardDescription>
                Select which columns to include
              </CardDescription>
            </CardHeader>
            <CardContent className='grid grid-cols-1 gap-1.5'>
              {COLUMNS.map((col) => {
                const checked = selectedColumns.includes(col.key);
                return (
                  <label
                    key={col.key}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors duration-150 ${
                      checked ?
                        "border-primary/30 bg-primary/5 text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-accent"
                    }`}>
                    <input
                      type='checkbox'
                      checked={checked}
                      onChange={() => toggleColumn(col.key)}
                      disabled={isExporting}
                      className='h-4 w-4 cursor-pointer rounded border-border-strong accent-primary disabled:cursor-not-allowed'
                    />
                    <span className='font-medium'>{col.label}</span>
                  </label>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-success-soft text-success-text'>
                  <Sparkles className='h-4 w-4' aria-hidden='true' />
                </span>
                Actions
              </CardTitle>
            </CardHeader>
            <CardContent className='space-y-3'>
              <Button
                onClick={handlePreview}
                disabled={
                  previewPending ||
                  isPreviewing ||
                  isExporting ||
                  selectedJobIds.length === 0
                }
                className='w-full'>
                {previewPending || isPreviewing ?
                  "Previewing..."
                : <>
                    <FileSpreadsheet className='mr-2 h-4 w-4' /> Preview CSV
                  </>
                }
              </Button>
              <Button
                onClick={handleExportCleanCsv}
                disabled={
                  creatingCleanExport ||
                  isExporting ||
                  exportPending ||
                  selectedJobIds.length === 0 ||
                  selectedProductTotal === 0
                }
                className='w-full'>
                {creatingCleanExport || isExporting ?
                  <>
                    <Loader2 className='mr-2 h-4 w-4 animate-spin' /> Exporting...
                  </>
                : <>
                    <ShieldCheck className='mr-2 h-4 w-4' /> Export Clean CSV
                  </>
                }
              </Button>
              <Button
                variant='secondary'
                onClick={handleExport}
                disabled={
                  exportPending ||
                  isExporting ||
                  creatingCleanExport ||
                  selectedJobIds.length === 0 ||
                  selectedProductTotal === 0
                }
                className='w-full'>
                {exportPending ?
                  "Exporting..."
                : <>
                    <Download className='mr-2 h-4 w-4' /> Download CSV
                  </>
                }
              </Button>
              <p className='text-xs text-muted-foreground'>
                Export Clean CSV scans every product in the selected batches and
                removes duplicate products before downloading.
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Clean export status + Preview */}
        <div className='space-y-6 lg:col-span-8'>
          {(isExporting || exportError || exportSummary) && (
            <Card className='overflow-hidden'>
              <CardHeader className='border-b border-border'>
                <CardTitle className='flex items-center gap-2'>
                  <span className='flex h-7 w-7 items-center justify-center rounded-md bg-ali-soft text-ali-text'>
                    <ShieldCheck className='h-4 w-4' aria-hidden='true' />
                  </span>
                  Clean CSV Export
                </CardTitle>
              </CardHeader>
              <CardContent className='space-y-4 pt-5'>
                {isExporting && (
                  <div className='space-y-2'>
                    <div className='flex items-center gap-2 text-sm font-medium text-foreground'>
                      <Loader2
                        className='h-4 w-4 animate-spin text-primary'
                        aria-hidden='true'
                      />
                      <span>{activeStageLabel}</span>
                    </div>
                    {showProgress && (
                      <>
                        <Progress value={exportJob?.progressPercent ?? 0} />
                        <p className='text-xs text-muted-foreground'>
                          {Math.min(
                            exportJob?.processed ?? 0,
                            exportJob?.total ?? 0,
                          ).toLocaleString()}{" "}
                          of {(exportJob?.total ?? 0).toLocaleString()} products
                          processed
                        </p>
                      </>
                    )}
                  </div>
                )}

                {exportError && (
                  <div className='flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger-text'>
                    <AlertTriangle
                      className='mt-0.5 h-4 w-4 flex-shrink-0'
                      aria-hidden='true'
                    />
                    <span>{exportError}</span>
                  </div>
                )}

                {exportSummary && !isExporting && (
                  <div className='space-y-4'>
                    <div className='flex items-start gap-2 text-sm font-medium text-success-text'>
                      <CheckCircle2
                        className='mt-0.5 h-4 w-4 flex-shrink-0'
                        aria-hidden='true'
                      />
                      <span>
                        Duplicate check completed. Your clean CSV is ready.
                      </span>
                    </div>
                    <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                      <SummaryStat
                        label='Total scanned'
                        value={exportSummary.totalScanned}
                      />
                      <SummaryStat
                        label='Unique found'
                        value={exportSummary.uniqueProducts}
                      />
                      <SummaryStat
                        label='Duplicates removed'
                        value={exportSummary.duplicatesRemoved}
                      />
                      <SummaryStat
                        label='Final export count'
                        value={exportSummary.exportedProducts}
                      />
                    </div>
                    <div className='flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground'>
                      {summaryFileSize && (
                        <span>
                          File size:{" "}
                          <span className='font-medium text-foreground'>
                            {summaryFileSize}
                          </span>
                        </span>
                      )}
                      {completedFilename && (
                        <span>
                          File:{" "}
                          <span className='font-medium text-foreground'>
                            {completedFilename}
                          </span>
                        </span>
                      )}
                      {exportSummary.skippedNonJpg > 0 && (
                        <span>
                          Skipped (non-JPG image):{" "}
                          <span className='font-medium text-foreground'>
                            {exportSummary.skippedNonJpg}
                          </span>
                        </span>
                      )}
                      {exportSummary.unverifiedIdentity > 0 && (
                        <span>
                          Kept with unverifiable identity:{" "}
                          <span className='font-medium text-foreground'>
                            {exportSummary.unverifiedIdentity}
                          </span>
                        </span>
                      )}
                      {exportSummary.invalidUrls > 0 && (
                        <span>
                          Invalid product URLs:{" "}
                          <span className='font-medium text-foreground'>
                            {exportSummary.invalidUrls}
                          </span>
                        </span>
                      )}
                    </div>
                    <Button
                      variant='outline'
                      size='sm'
                      onClick={handleDownloadCompleted}
                      disabled={!completedJobId || isDownloading}>
                      {isDownloading ?
                        <>
                          <Loader2 className='mr-2 h-4 w-4 animate-spin' />{" "}
                          Preparing download...
                        </>
                      : <>
                          <Download className='mr-2 h-4 w-4' /> Download clean CSV
                        </>
                      }
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card className='flex h-full flex-col overflow-hidden'>
            <CardHeader className='flex flex-row items-center justify-between space-y-0 border-b border-border'>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-surface-secondary text-muted-foreground'>
                  <FileSpreadsheet className='h-4 w-4' aria-hidden='true' />
                </span>
                CSV Preview
              </CardTitle>
              <Badge variant={preview ? "success" : "secondary"}>
                {preview ? `${totalProducts} products available` : "No preview"}
              </Badge>
            </CardHeader>
            <CardContent className='flex-1 p-0'>
              {!preview ?
                <div className='flex h-[420px] flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground'>
                  <div className='flex h-14 w-14 items-center justify-center rounded-xl bg-surface-secondary'>
                    <Clock className='h-7 w-7 opacity-60' aria-hidden='true' />
                  </div>
                  <div>
                    <p className='text-sm font-medium text-foreground'>
                      Nothing to preview yet
                    </p>
                    <p className='mt-1 max-w-xs text-sm text-muted-foreground'>
                      Select one or more batches, then click Preview to see the
                      CSV output.
                    </p>
                  </div>
                </div>
              : <div className='scrollbar-thin max-h-[60vh] min-h-[280px] overflow-auto rounded-b-xl bg-navy-dark p-4 font-mono text-xs leading-6 text-sidebar-foreground whitespace-pre-wrap break-all'>
                  {preview}
                </div>
              }
            </CardContent>
            <CardFooter className='flex flex-col items-start justify-between gap-3 border-t border-border sm:flex-row sm:items-center'>
              <span className='text-xs text-muted-foreground'>
                <span className='font-semibold text-foreground'>
                  {totalProducts}
                </span>{" "}
                total products will be exported
                {previewSummary && previewSummary.duplicatesRemoved > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span className='font-semibold text-foreground'>
                      {previewSummary.duplicatesRemoved}
                    </span>{" "}
                    duplicates removed from{" "}
                    {previewSummary.totalScanned} scanned
                  </>
                )}
                {skippedProducts > 0 &&
                  ` · ${skippedProducts} skipped (image is not JPG)`}
              </span>
              <div className='flex items-center gap-2'>
                <Button variant='outline' size='sm' onClick={() => {}}>
                  <ExternalLink className='mr-1 h-4 w-4' /> Open in Excel
                </Button>
              </div>
            </CardFooter>
          </Card>
        </div>
      </div>

      {/* Export history */}
      <Card className='overflow-hidden'>
        <CardHeader className='border-b border-border'>
          <CardTitle>Export History</CardTitle>
          <p className='mt-1 text-sm text-muted-foreground'>
            Your most recent CSV export files
          </p>
        </CardHeader>
        <CardContent className='p-0'>
          {logsPending ?
            <div className='space-y-3 p-5'>
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className='h-10 w-full animate-pulse rounded-lg bg-muted'
                />
              ))}
            </div>
          : logs?.logs?.length === 0 ?
            <div className='flex h-40 flex-col items-center justify-center gap-2 text-sm text-muted-foreground'>
              <FileSpreadsheet className='h-7 w-7 opacity-40' />
              No exports yet.
            </div>
          : <Table className='min-w-[640px]'>
              <TableHeader>
                <TableRow>
                  <TableHead className='w-64'>Filename</TableHead>
                  <TableHead className='w-24 text-right'>Products</TableHead>
                  <TableHead className='w-48'>Job</TableHead>
                  <TableHead className='w-48 text-right'>Exported</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(logs?.logs ?? []).map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className='font-medium text-foreground'>
                      <span className='inline-flex items-center gap-2'>
                        <FileSpreadsheet className='h-4 w-4 flex-shrink-0 text-success' />
                        <span className='truncate'>{log.filename}</span>
                      </span>
                    </TableCell>
                    <TableCell className='text-right font-medium text-foreground'>
                      {log.productCount}
                    </TableCell>
                    <TableCell className='text-sm text-muted-foreground'>
                      {log.importJob?.keyword ?? "—"}
                    </TableCell>
                    <TableCell className='text-right text-xs text-muted-foreground'>
                      {new Date(log.exportedAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          }
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: number }) {
  return (
    <div className='rounded-lg border border-border bg-surface-secondary/60 px-3 py-2'>
      <p className='text-[11px] font-medium uppercase tracking-wide text-muted-foreground'>
        {label}
      </p>
      <p className='mt-0.5 text-lg font-semibold tabular-nums text-foreground'>
        {value.toLocaleString()}
      </p>
    </div>
  );
}

function formatBytes(bytes?: number): string | null {
  if (bytes == null || !Number.isFinite(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "response" in error) {
    const resp = (error as any).response?.data;
    return resp?.error ?? resp?.message ?? String(error);
  }
  return String(error ?? "An error occurred");
}
