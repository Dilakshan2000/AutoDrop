"use client";

import * as React from "react";
import {
  usePreviewExport,
  useExportProducts,
  useExportLogs,
  useImportJobs,
  useDeleteImportJobs,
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
  const [totalProducts, setTotalProducts] = React.useState(0);
  const [skippedProducts, setSkippedProducts] = React.useState(0);
  const [isPreviewing, setIsPreviewing] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);

  const { mutate: previewExport, isPending: previewPending } =
    usePreviewExport();
  const { mutate: exportProducts, isPending: exportPending } =
    useExportProducts();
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
    setTotalProducts(0);
    setSkippedProducts(0);
  };

  const toggleJob = (id: string) => {
    setSelectedJobIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    clearPreview();
  };

  const allSelected = jobs.length > 0 && selectedJobIds.length === jobs.length;
  const toggleAllJobs = () => {
    setSelectedJobIds(allSelected ? [] : jobs.map((j) => j.id));
    clearPreview();
  };

  const handleDeleteSelected = () => {
    if (!selectedJobIds.length) return;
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
    setSelectedColumns((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handlePreview = () => {
    setIsPreviewing(true);
    previewExport(
      { columns: selectedColumns, importJobIds: selectedJobIds },
      {
        onSuccess: (data) => {
          setPreview(data.preview);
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

  const handleExport = () => {
    setIsExporting(true);
    exportProducts(
      { columns: selectedColumns, importJobIds: selectedJobIds },
      {
        onSuccess: (blob) => {
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `aliexpress_products_${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
          setIsExporting(false);
          toast({
            title: "Export complete",
            description: "CSV file downloaded.",
          });
        },
        onError: (err) => {
          toast({
            title: "Export failed",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
          setIsExporting(false);
        },
      },
    );
  };

  return (
    <div className='space-y-6'>
      <div className='flex flex-col md:flex-row md:items-center md:justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-foreground'>CSV Exports</h1>
          <p className='text-muted-foreground'>
            Pick the import batches you want, then preview and export them to
            CSV.
          </p>
        </div>
        <div className='flex items-center gap-2'>
          <Button
            variant='outline'
            onClick={() => {
              refetchJobs();
              refetchLogs();
            }}
            size='sm'>
            <RefreshCw className='h-4 w-4 mr-2' /> Refresh
          </Button>
        </div>
      </div>

      <div className='grid grid-cols-1 lg:grid-cols-12 gap-6'>
        {/* Column selector + actions */}
        <div className='lg:col-span-4 space-y-6'>
          <Card>
            <CardHeader>
              <div className='flex items-center justify-between'>
                <CardTitle className='text-sm font-medium'>Batches</CardTitle>
                <label className='flex items-center gap-2 text-xs text-muted-foreground cursor-pointer'>
                  <input
                    type='checkbox'
                    checked={allSelected}
                    onChange={toggleAllJobs}
                    className='h-4 w-4 rounded border-input'
                  />
                  Select all
                </label>
              </div>
              <CardDescription>
                Only the selected batches are exported. Delete batches you don't
                want.
              </CardDescription>
            </CardHeader>
            <CardContent className='space-y-1 max-h-80 overflow-y-auto pr-2'>
              {jobsPending ?
                <p className='text-sm text-muted-foreground'>
                  Loading batches...
                </p>
              : jobs.length === 0 ?
                <p className='text-sm text-muted-foreground'>
                  No batches yet. Import products first.
                </p>
              : jobs.map((job) => (
                  <label
                    key={job.id}
                    className='flex items-start gap-2 p-2 rounded hover:bg-accent cursor-pointer transition-colors'>
                    <input
                      type='checkbox'
                      checked={selectedJobIds.includes(job.id)}
                      onChange={() => toggleJob(job.id)}
                      className='h-4 w-4 mt-1 rounded border-input'
                    />
                    <span className='flex-1 min-w-0'>
                      <span className='block text-sm font-medium text-foreground truncate'>
                        {job.keyword || job.categoryName || "Untitled batch"}
                      </span>
                      <span className='block text-xs text-muted-foreground'>
                        {new Date(job.createdAt).toLocaleString()} ·{" "}
                        {job.productCount ?? 0} products · {job.status}
                      </span>
                    </span>
                  </label>
                ))
              }
            </CardContent>
            <CardFooter className='border-t flex items-center justify-between gap-2'>
              <span className='text-xs text-muted-foreground'>
                {selectedJobIds.length} selected · {selectedProductTotal}{" "}
                products
              </span>
              <Button
                variant='outline'
                size='sm'
                onClick={handleDeleteSelected}
                disabled={!selectedJobIds.length || deleting}>
                <Trash2 className='h-4 w-4 mr-1' />{" "}
                {deleting ? "Deleting..." : "Delete selected"}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>Columns</CardTitle>
              <CardDescription>Select which columns to include</CardDescription>
            </CardHeader>
            <CardContent className='space-y-2 max-h-96 overflow-y-auto pr-2'>
              {COLUMNS.map((col) => (
                <label
                  key={col.key}
                  className='flex items-center gap-2 p-2 rounded hover:bg-accent cursor-pointer transition-colors'>
                  <input
                    type='checkbox'
                    checked={selectedColumns.includes(col.key)}
                    onChange={() => toggleColumn(col.key)}
                    className='h-4 w-4 rounded border-input'
                  />
                  <span className='text-sm text-foreground'>{col.label}</span>
                </label>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>Actions</CardTitle>
            </CardHeader>
            <CardContent className='space-y-3'>
              <Button
                onClick={handlePreview}
                disabled={
                  previewPending || isPreviewing || selectedJobIds.length === 0
                }
                className='w-full'>
                {previewPending || isPreviewing ?
                  <span className='flex items-center justify-center'>
                    Previewing...
                  </span>
                : <>
                    <FileSpreadsheet className='h-4 w-4 mr-2' /> Preview CSV
                  </>
                }
              </Button>
              <Button
                onClick={handleExport}
                disabled={
                  exportPending ||
                  isExporting ||
                  selectedJobIds.length === 0 ||
                  selectedProductTotal === 0
                }
                className='w-full'>
                {exportPending || isExporting ?
                  <span className='flex items-center justify-center'>
                    Exporting...
                  </span>
                : <>
                    <Download className='h-4 w-4 mr-2' /> Download CSV
                  </>
                }
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Preview */}
        <div className='lg:col-span-8'>
          <Card>
            <CardHeader className='flex items-center justify-between'>
              <CardTitle className='text-sm font-medium'>CSV Preview</CardTitle>
              <Badge variant={preview ? "success" : "default"}>
                {preview ? `${totalProducts} products available` : "No preview"}
              </Badge>
            </CardHeader>
            <CardContent className='p-0'>
              {!preview ?
                <div className='h-96 flex flex-col items-center justify-center text-muted-foreground'>
                  <Clock className='h-12 w-12 mb-3 opacity-50' />
                  <p>
                    Select one or more batches, then click Preview to see the
                    CSV output.
                  </p>
                </div>
              : <div className='overflow-auto border rounded-lg p-4 max-h-[60vh] font-mono text-xs text-muted-foreground whitespace-pre-wrap break-all'>
                  {preview}
                </div>
              }
            </CardContent>
            <CardFooter className='border-t flex items-center justify-between'>
              <span className='text-xs text-muted-foreground'>
                {totalProducts} total products will be exported
                {skippedProducts > 0 &&
                  ` · ${skippedProducts} skipped (image is not JPG)`}
              </span>
              <div className='flex items-center gap-2'>
                <Button variant='outline' size='sm' onClick={() => {}}>
                  <ExternalLink className='h-4 w-4 mr-1' /> Open in Excel
                </Button>
              </div>
            </CardFooter>
          </Card>
        </div>
      </div>

      {/* Export history */}
      <Card>
        <CardHeader>
          <CardTitle className='text-sm font-medium'>Export History</CardTitle>
        </CardHeader>
        <CardContent>
          {logsPending ?
            <div className='h-48 flex items-center justify-center text-muted-foreground'>
              Loading history...
            </div>
          : logs?.logs?.length === 0 ?
            <div className='h-48 flex items-center justify-center text-muted-foreground'>
              No exports yet.
            </div>
          : <div className='overflow-auto'>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className='w-48'>Filename</TableHead>
                    <TableHead className='text-right w-20'>Products</TableHead>
                    <TableHead className='w-48'>Job</TableHead>
                    <TableHead className='text-right w-48'>Exported</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(logs?.logs ?? []).map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className='font-medium text-foreground'>
                        {log.filename}
                      </TableCell>
                      <TableCell className='text-right text-muted-foreground'>
                        {log.productCount}
                      </TableCell>
                      <TableCell className='text-muted-foreground text-sm'>
                        {log.importJob?.keyword ?? "—"}
                      </TableCell>
                      <TableCell className='text-right text-xs text-muted-foreground'>
                        {new Date(log.exportedAt).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          }
        </CardContent>
      </Card>
    </div>
  );
}

function extractErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "response" in error) {
    const resp = (error as any).response?.data;
    return resp?.error ?? resp?.message ?? String(error);
  }
  return String(error ?? "An error occurred");
}
