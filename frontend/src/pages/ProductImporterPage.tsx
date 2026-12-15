"use client";

import * as React from "react";
import {
  useImportProducts,
  useImportJobs,
  useCancelImportJob,
  useImportJobProgress,
  ACTIVE_JOB_STATUSES,
} from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Download, Play, StopCircle } from "lucide-react";
import type { ImportProductsInput } from "@/services/api-hooks";
import type { ImportJobSummary } from "@/types";

const SHIPPING_TYPES: { value: "free" | "paid" | "any"; label: string }[] = [
  { value: "any", label: "Any Shipping" },
  { value: "free", label: "Free Shipping" },
  { value: "paid", label: "Paid Shipping" },
];

const RATING_OPTIONS = [
  { value: "", label: "Any" },
  { value: "4", label: "4★ & up" },
  { value: "3", label: "3★ & up" },
  { value: "2", label: "2★ & up" },
];

export function ProductImporterPage() {
  const { toast } = useToast();
  const { data: jobs, isPending: jobsPending } = useImportJobs(20, 0);
  const { mutate: importProducts, isPending: importing } = useImportProducts();
  const { mutate: cancelJob, isPending: cancelling } = useCancelImportJob();

  const [filters, setFilters] = React.useState<ImportProductsInput>({
    keyword: "",
    shippingType: "any",
    minRating: undefined,
    minPrice: undefined,
    maxPrice: undefined,
    minOrders: undefined,
    requestedCount: 20,
  });

  const [activeJobId, setActiveJobId] = React.useState<string | null>(null);

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    importProducts(
      {
        ...filters,
        requestedCount: Math.min(Number(filters.requestedCount) || 20, 100),
      },
      {
        onSuccess: (data) => {
          setActiveJobId(data.jobId);
          toast({
            title: "Import started",
            description: `Job ${data.jobId} is processing`,
          });
        },
        onError: (err) => {
          // 409 = an import is already running: show it instead of starting a second one
          const running = (err as any)?.response?.data?.jobId;
          if ((err as any)?.response?.status === 409 && running)
            setActiveJobId(running);
          toast({
            title: "Import not started",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
        },
      },
    );
  };

  // Pick up a job that is still running after a page reload / navigation
  const runningFromList = jobs?.jobs?.find((j) =>
    ACTIVE_JOB_STATUSES.includes(j.status),
  );
  const trackedId = activeJobId ?? runningFromList?.id ?? null;
  const { data: liveJob } = useImportJobProgress(trackedId);
  const activeJob =
    liveJob ??
    (trackedId ? jobs?.jobs?.find((j) => j.id === trackedId) : undefined);

  return (
    <div className='space-y-6'>
      <div className='flex flex-col md:flex-row md:items-center md:justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-foreground'>
            Product Importer
          </h1>
          <p className='text-muted-foreground'>
            Bulk import up to 100 products with real-time progress tracking.
          </p>
        </div>
      </div>

      <div className='grid grid-cols-1 lg:grid-cols-4 gap-6'>
        {/* Left: import form */}
        <div className='lg:col-span-1 space-y-6'>
          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>
                Start New Import
              </CardTitle>
            </CardHeader>
            <CardContent className='space-y-4'>
              <form onSubmit={handleImport} className='space-y-4'>
                <div className='space-y-2'>
                  <Label htmlFor='keyword'>Keyword</Label>
                  <Input
                    id='keyword'
                    value={filters.keyword ?? ""}
                    onChange={(e) =>
                      setFilters({ ...filters, keyword: e.target.value })
                    }
                    placeholder='e.g. wireless earbuds'
                  />
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='shippingType'>Shipping Type</Label>
                  <Select
                    id='shippingType'
                    value={filters.shippingType ?? "any"}
                    onValueChange={(v) =>
                      setFilters({ ...filters, shippingType: v as any })
                    }
                    options={SHIPPING_TYPES}
                  />
                </div>
                <div className='grid grid-cols-2 gap-4'>
                  <div className='space-y-2'>
                    <Label htmlFor='minPrice'>Min Price ($)</Label>
                    <Input
                      id='minPrice'
                      type='number'
                      value={filters.minPrice?.toString() ?? ""}
                      onChange={(e) =>
                        setFilters({
                          ...filters,
                          minPrice:
                            e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                    />
                  </div>
                  <div className='space-y-2'>
                    <Label htmlFor='maxPrice'>Max Price ($)</Label>
                    <Input
                      id='maxPrice'
                      type='number'
                      value={filters.maxPrice?.toString() ?? ""}
                      onChange={(e) =>
                        setFilters({
                          ...filters,
                          maxPrice:
                            e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                    />
                  </div>
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='requestedCount'>Number to Import</Label>
                  <Input
                    id='requestedCount'
                    type='number'
                    min='1'
                    max='100'
                    value={filters.requestedCount?.toString() ?? "20"}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        requestedCount: Math.min(
                          Math.max(Number(e.target.value) || 1, 1),
                          100,
                        ),
                      })
                    }
                  />
                  <p className='text-xs text-muted-foreground'>
                    Max 100 products per import
                  </p>
                </div>
                <Button
                  type='submit'
                  disabled={importing || !filters.keyword}
                  className='w-full'>
                  {importing ?
                    "Importing..."
                  : <>
                      <Play className='h-4 w-4 mr-2' /> Start Import
                    </>
                  }
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>
                Quick Filters
              </CardTitle>
            </CardHeader>
            <CardContent className='space-y-3'>
              <div className='space-y-2'>
                <Label htmlFor='minRating'>Min Rating</Label>
                <Select
                  id='minRating'
                  value={String(filters.minRating ?? "")}
                  onValueChange={(v) =>
                    setFilters({
                      ...filters,
                      minRating: v ? Number(v) : undefined,
                    })
                  }
                  options={RATING_OPTIONS}
                />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='minOrders'>Min Orders</Label>
                <Input
                  id='minOrders'
                  type='number'
                  value={filters.minOrders?.toString() ?? ""}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      minOrders:
                        e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: active job + history */}
        <div className='lg:col-span-3 space-y-6'>
          {activeJob ?
            <ActiveJobCard
              job={activeJob}
              onCancel={() => cancelJob(activeJob.id)}
              isCancelling={cancelling}
            />
          : <EmptyImportCard />}

          <Card>
            <CardHeader className='flex items-center justify-between'>
              <CardTitle className='text-sm font-medium'>
                Import History
              </CardTitle>
              <Button variant='ghost' size='sm'>
                Refresh
              </Button>
            </CardHeader>
            <CardContent>
              {jobsPending ?
                <div className='h-32 flex items-center justify-center text-muted-foreground'>
                  Loading...
                </div>
              : jobs?.jobs?.length === 0 ?
                <div className='h-32 flex items-center justify-center text-muted-foreground'>
                  No import jobs yet.
                </div>
              : <div className='overflow-auto'>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className='w-48'>Job ID</TableHead>
                        <TableHead>Keyword</TableHead>
                        <TableHead className='text-right w-20'>
                          Requested
                        </TableHead>
                        <TableHead className='text-right w-20'>
                          Imported
                        </TableHead>
                        <TableHead className='text-right w-20'>
                          Failed
                        </TableHead>
                        <TableHead className='w-40'>Status</TableHead>
                        <TableHead className='text-right w-48'>
                          Created
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(jobs?.jobs ?? []).map((job) => (
                        <TableRow key={job.id}>
                          <TableCell className='font-mono text-xs text-muted-foreground'>
                            {job.id}
                          </TableCell>
                          <TableCell className='text-sm'>
                            {job.keyword ?? job.categoryName ?? "—"}
                          </TableCell>
                          <TableCell className='text-right text-muted-foreground'>
                            {job.requestedCount}
                          </TableCell>
                          <TableCell className='text-right text-foreground'>
                            {job.importedCount}
                          </TableCell>
                          <TableCell className='text-right text-muted-foreground'>
                            {job.failedCount}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                job.status === "COMPLETED" ?
                                  "success"
                                : "default"
                              }>
                              {job.status}
                            </Badge>
                            {job.errorMessage && (
                              <p className='mt-1 max-w-xs text-xs text-muted-foreground'>
                                {job.errorMessage}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className='text-right text-xs text-muted-foreground'>
                            {new Date(job.createdAt).toLocaleDateString()}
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
      </div>
    </div>
  );
}

function ActiveJobCard({
  job,
  onCancel,
  isCancelling,
}: {
  job: ImportJobSummary & {
    duplicateCount?: number;
    errorMessage?: string | null;
  };
  onCancel: () => void;
  isCancelling: boolean;
}) {
  const isActive = job.status === "PENDING" || job.status === "RUNNING";
  const rawPercent =
    job.requestedCount > 0 ?
      Math.round((job.importedCount / job.requestedCount) * 100)
    : 0;
  // a finished job is 100%; a running one never shows 100% before it is really done
  const percent =
    job.status === "COMPLETED" ? 100
    : isActive ? Math.min(rawPercent, 99)
    : rawPercent;
  const stage =
    job.status === "PENDING" ? "Starting..."
    : job.status === "RUNNING" && job.retrievedCount === 0 ?
      "Searching AliExpress..."
    : job.status === "RUNNING" ?
      `Checked ${job.retrievedCount} results · ${job.importedCount} of ${job.requestedCount} imported`
    : `${job.importedCount} of ${job.requestedCount} imported`;
  const statusColors: Record<string, string> = {
    PENDING: "text-muted-foreground",
    RUNNING: "text-primary",
    COMPLETED: "text-green-600",
    FAILED: "text-red-600",
    CANCELLED: "text-amber-600",
  };

  return (
    <Card className='border-l-4 border-primary'>
      <CardHeader className='flex items-center justify-between'>
        <div className='flex items-center gap-3'>
          <Download className='h-5 w-5 text-primary' />
          <div>
            <CardTitle className='text-sm font-medium'>Active Import</CardTitle>
            <span className='text-xs text-muted-foreground'>{job.status}</span>
          </div>
        </div>
        <Badge variant='default' style={{ color: statusColors[job.status] }}>
          {job.status}
        </Badge>
      </CardHeader>
      <CardContent className='space-y-4'>
        <div className='space-y-2'>
          <div className='flex items-center justify-between text-sm'>
            <span className='text-muted-foreground'>Progress</span>
            <span className='font-medium'>{percent}%</span>
          </div>
          <Progress value={percent} />
          <p className='text-xs text-muted-foreground'>{stage}</p>
        </div>
        <div className='grid grid-cols-3 gap-4 text-center'>
          <StatMini
            label='Imported'
            value={job.importedCount}
            color='text-green-600'
          />
          <StatMini
            label='Duplicates'
            value={job.duplicateCount}
            color='text-amber-600'
          />
          <StatMini
            label='Failed'
            value={job.failedCount}
            color='text-red-600'
          />
        </div>
        {job.errorMessage && (
          <div className='p-3 rounded bg-destructive/10 border border-destructive/20 text-destructive text-sm'>
            {job.errorMessage}
          </div>
        )}
      </CardContent>
      <CardFooter>
        <Button
          variant='outline'
          onClick={onCancel}
          disabled={isCancelling || !isActive}
          className='w-full'>
          {isCancelling ?
            "Cancelling..."
          : <>
              <StopCircle className='h-4 w-4 mr-2' /> Cancel Import
            </>
          }
        </Button>
      </CardFooter>
    </Card>
  );
}

function StatMini({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div>
      <div className='text-xs text-muted-foreground'>{label}</div>
      <div className='text-lg font-bold' style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function EmptyImportCard() {
  return (
    <Card className='h-96 flex flex-col items-center justify-center text-muted-foreground'>
      <Download className='h-12 w-12 mb-3 opacity-50' />
      <h3 className='font-medium text-foreground'>No active import</h3>
      <p className='text-xs mt-1'>
        Start a bulk import from the left panel to track progress here.
      </p>
    </Card>
  );
}

function extractErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "response" in error) {
    const resp = (error as any).response?.data;
    return resp?.error ?? resp?.message ?? String(error);
  }
  return String(error ?? "An error occurred");
}
