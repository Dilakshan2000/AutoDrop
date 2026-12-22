"use client";

import * as React from "react";
import {
  useImportProducts,
  useImportJobs,
  useCancelImportJob,
  useImportJobProgress,
  useDestinationCountry,
  useSaveDestinationCountry,
  ACTIVE_JOB_STATUSES,
} from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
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
import { Progress } from "@/components/ui/progress";
import { CountrySelect } from "@/components/ui/country-select";
import {
  DEFAULT_DESTINATION_COUNTRY,
  getCountryByCode,
  SUPPORTED_COUNTRIES,
} from "@/lib/countries";
import { Download, Play, StopCircle, RefreshCw, Globe2, Check, Save } from "lucide-react";
import type { ImportProductsInput } from "@/services/api-hooks";
import type { ImportJobSummary } from "@/types";
import { cn } from "@/lib/utils";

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
  const {
    data: jobs,
    isPending: jobsPending,
    refetch: refetchJobs,
  } = useImportJobs(20, 0);
  const { mutate: importProducts, isPending: importing } = useImportProducts();
  const { mutate: cancelJob, isPending: cancelling } = useCancelImportJob();
  const {
    data: destinationSettings,
    isPending: destinationPending,
  } = useDestinationCountry();
  const { mutate: saveDestination, isPending: savingDestination } =
    useSaveDestinationCountry();

  // The saved destination always lives on the server. The local selection is
  // only persisted when the user explicitly clicks "Save destination".
  const savedCountryCode =
    destinationSettings?.destinationCountry ?? DEFAULT_DESTINATION_COUNTRY;
  const savedCountry =
    getCountryByCode(savedCountryCode) ?? getCountryByCode(DEFAULT_DESTINATION_COUNTRY)!;
  const [pendingCountry, setPendingCountry] = React.useState<string | null>(null);
  const selectedCountryCode = pendingCountry ?? savedCountryCode;
  const hasUnsavedDestination =
    pendingCountry != null && pendingCountry !== savedCountryCode;

  const handleSaveDestination = () => {
    if (!pendingCountry || !hasUnsavedDestination) return;
    saveDestination(
      { countryCode: pendingCountry },
      {
        onSuccess: (data) => {
          setPendingCountry(data.destinationCountry);
          toast({
            title: "Destination saved",
            description: `Imports will now deliver to ${data.country.flag} ${data.country.name}.`,
          });
        },
        onError: (err) => {
          toast({
            title: "Could not save destination",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
        },
      },
    );
  };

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
    if (destinationPending || hasUnsavedDestination) return;
    importProducts(
      {
        ...filters,
        destinationCountry: savedCountryCode,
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
      <PageHeader
        title='Product Importer'
        description='Bulk import up to 100 products with real-time progress tracking.'
      />

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-12'>
        {/* Left: import configuration */}
        <div className='space-y-5 lg:col-span-4'>
          <Card>
            <CardHeader>
              <CardTitle>Start New Import</CardTitle>
              <p className='text-sm text-muted-foreground'>
                Configure what to import from AliExpress
              </p>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleImport} className='space-y-5'>
                <div className='space-y-2 rounded-xl border border-border bg-surface-secondary/60 p-3'>
                  <div className='flex items-center gap-1.5'>
                    <Globe2
                      className='h-3.5 w-3.5 text-muted-foreground'
                      aria-hidden='true'
                    />
                    <Label htmlFor='destinationCountry' className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>
                      Delivery Destination
                    </Label>
                  </div>
                  <CountrySelect
                    id='destinationCountry'
                    value={selectedCountryCode}
                    onValueChange={(code) => setPendingCountry(code)}
                    countries={
                      destinationSettings?.countries?.length ?
                        destinationSettings.countries
                      : SUPPORTED_COUNTRIES
                    }
                    disabled={destinationPending || savingDestination}
                  />
                  <div className='flex flex-wrap items-center gap-2'>
                    {destinationPending ?
                      <span className='text-xs text-muted-foreground'>
                        Loading saved destination...
                      </span>
                    : <>
                        <span className='inline-flex items-center gap-1.5 rounded-md bg-card px-2 py-1 text-xs font-medium text-foreground ring-1 ring-border'>
                          <span aria-hidden='true'>{savedCountry.flag}</span>
                          Importing to {savedCountry.name}
                        </span>
                        {!destinationSettings?.saved && !hasUnsavedDestination && (
                          <span className='text-xs text-muted-foreground'>
                            Default
                          </span>
                        )}
                        {!hasUnsavedDestination && destinationSettings?.saved && (
                          <span className='inline-flex items-center gap-1 text-xs font-medium text-success-text'>
                            <Check className='h-3.5 w-3.5' aria-hidden='true' />
                            Saved
                          </span>
                        )}
                      </>
                    }
                  </div>
                  {hasUnsavedDestination ?
                    <div className='flex items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-soft px-2.5 py-2'>
                      <p className='text-xs text-warning-text'>
                        Unsaved selection. Save it to use{" "}
                        {getCountryByCode(selectedCountryCode)?.name ??
                          selectedCountryCode}{" "}
                        for imports.
                      </p>
                      <Button
                        type='button'
                        size='sm'
                        onClick={handleSaveDestination}
                        disabled={savingDestination}>
                        <Save className='mr-1.5 h-3.5 w-3.5' aria-hidden='true' />
                        {savingDestination ? "Saving..." : "Save"}
                      </Button>
                    </div>
                  : <p className='text-xs text-muted-foreground'>
                      {destinationPending ?
                        "Loading your saved destination country..."
                      : destinationSettings?.saved ?
                        `Only products available for delivery to ${savedCountry.name} will be imported.`
                      : "Products are checked for delivery to United Kingdom by default. Choose a country and save to change it."
                      }
                    </p>
                  }
                </div>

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

                <div className='space-y-3'>
                  <p className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>
                    Supplier filters
                  </p>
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
                  <div className='grid grid-cols-2 gap-3'>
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
                              e.target.value ?
                                Number(e.target.value)
                              : undefined,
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
                              e.target.value ?
                                Number(e.target.value)
                              : undefined,
                          })
                        }
                      />
                    </div>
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
                  disabled={
                    importing ||
                    destinationPending ||
                    !filters.keyword ||
                    hasUnsavedDestination ||
                    savingDestination
                  }
                  className='w-full'>
                  {importing ?
                    "Importing..."
                  : <>
                      <Play className='mr-2 h-4 w-4' /> Start Import
                    </>
                  }
                </Button>
                {hasUnsavedDestination && (
                  <p className='text-center text-xs text-warning-text'>
                    Save your destination country above to start importing.
                  </p>
                )}
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Quick Filters</CardTitle>
              <p className='text-sm text-muted-foreground'>
                Narrow down results by quality
              </p>
            </CardHeader>
            <CardContent className='space-y-4'>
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
        <div className='space-y-6 lg:col-span-8'>
          {activeJob ?
            <ActiveJobCard
              job={activeJob}
              onCancel={() => cancelJob(activeJob.id)}
              isCancelling={cancelling}
            />
          : <EmptyImportCard />}

          <Card className='overflow-hidden'>
            <CardHeader className='flex flex-row items-center justify-between space-y-0 border-b border-border'>
              <div>
                <CardTitle>Import History</CardTitle>
                <p className='mt-1 text-sm text-muted-foreground'>
                  Recent import jobs and their progress
                </p>
              </div>
              <Button
                variant='outline'
                size='sm'
                onClick={() => refetchJobs()}>
                <RefreshCw className='mr-2 h-4 w-4' /> Refresh
              </Button>
            </CardHeader>
            <CardContent className='p-0'>
              {jobsPending ? (
                <div className='space-y-3 p-5'>
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div
                      key={i}
                      className='h-10 w-full animate-pulse rounded-lg bg-muted'
                    />
                  ))}
                </div>
              ) : jobs?.jobs?.length === 0 ? (
                <div className='flex h-32 flex-col items-center justify-center gap-1 text-muted-foreground'>
                  <Download className='h-6 w-6 opacity-50' />
                  <span className='text-sm'>No import jobs yet.</span>
                </div>
              ) : (
                <Table className='min-w-[900px]'>
                  <TableHeader>
                    <TableRow>
                      <TableHead className='w-40'>Job ID</TableHead>
                      <TableHead>Keyword</TableHead>
                      <TableHead className='w-32'>Destination</TableHead>
                      <TableHead className='w-24 text-right'>Requested</TableHead>
                      <TableHead className='w-24 text-right'>Checked</TableHead>
                      <TableHead className='w-24 text-right'>Imported</TableHead>
                      <TableHead className='w-24 text-right'>Skipped</TableHead>
                      <TableHead className='w-20 text-right'>Failed</TableHead>
                      <TableHead className='w-44'>Status</TableHead>
                      <TableHead className='w-32 text-right'>Created</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(jobs?.jobs ?? []).map((job) => {
                      const destination = getCountryByCode(job.destinationCountry);
                      return (
                        <TableRow key={job.id}>
                          <TableCell className='max-w-[160px] truncate font-mono text-xs text-muted-foreground'>
                            {job.id}
                          </TableCell>
                          <TableCell className='text-sm font-medium text-foreground'>
                            {job.keyword ?? job.categoryName ?? "—"}
                          </TableCell>
                          <TableCell className='text-sm text-foreground'>
                            {destination ?
                              <span className='inline-flex items-center gap-1.5'>
                                <span aria-hidden='true'>{destination.flag}</span>
                                <span>{destination.name}</span>
                              </span>
                            : job.destinationCountry ?
                              <span>{job.destinationCountry}</span>
                            : <span className='text-muted-foreground'>—</span>
                            }
                          </TableCell>
                          <TableCell className='text-right text-muted-foreground'>
                            {job.requestedCount}
                          </TableCell>
                          <TableCell className='text-right text-muted-foreground'>
                            {job.checkedCount ?? 0}
                          </TableCell>
                          <TableCell className='text-right font-medium text-foreground'>
                            {job.importedCount}
                          </TableCell>
                          <TableCell className='text-right text-muted-foreground'>
                            {job.skippedCount ?? 0}
                          </TableCell>
                          <TableCell className='text-right text-muted-foreground'>
                            {job.failedCount}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={job.status} />
                            {job.errorMessage && (
                              <p className='mt-1 max-w-xs text-xs text-danger-text'>
                                {job.errorMessage}
                              </p>
                            )}
                            {!!job.unverifiedCount && job.unverifiedCount > 0 && (
                              <p className='mt-1 max-w-xs text-xs text-warning-text'>
                                {job.unverifiedCount} product
                                {job.unverifiedCount === 1 ? "" : "s"} could not
                                be verified for delivery.
                              </p>
                            )}
                          </TableCell>
                          <TableCell className='text-right text-xs text-muted-foreground'>
                            {new Date(job.createdAt).toLocaleDateString()}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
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
      `Checked ${job.checkedCount ?? 0} for delivery · ${job.importedCount} of ${job.requestedCount} imported`
    : `${job.importedCount} of ${job.requestedCount} imported`;

  const destination = getCountryByCode(job.destinationCountry);
  const destinationLabel =
    destination ? `${destination.flag} ${destination.name}`
    : job.destinationCountry ?? null;
  const checkedCount = job.checkedCount ?? 0;
  const availableCount = job.availableCount ?? 0;
  const unavailableCount = job.unavailableCount ?? 0;
  const unverifiedCount = job.unverifiedCount ?? 0;
  const skippedCount = job.skippedCount ?? unavailableCount + unverifiedCount;

  return (
    <Card className='overflow-hidden border-t-2 border-t-primary'>
      <CardHeader className='flex flex-row items-center justify-between space-y-0 border-b border-border'>
        <div className='flex items-center gap-3'>
          <div className='flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary-text'>
            <Download className='h-5 w-5' aria-hidden='true' />
          </div>
          <div>
            <CardTitle>Active Import</CardTitle>
            <p className='mt-0.5 text-xs text-muted-foreground'>
              {isActive ? "Processing in real time" : "Import finished"}
            </p>
          </div>
        </div>
        <StatusBadge status={job.status} />
      </CardHeader>
      <CardContent className='space-y-5 pt-5'>
        {destinationLabel && (
          <div className='flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-secondary px-3 py-2 text-sm text-foreground'>
            <Globe2 className='h-4 w-4 text-muted-foreground' aria-hidden='true' />
            <span className='text-muted-foreground'>Delivery destination:</span>
            <span className='font-semibold text-foreground'>
              {destinationLabel}
            </span>
          </div>
        )}
        <div className='space-y-2'>
          <div className='flex items-center justify-between text-sm'>
            <span className='text-muted-foreground'>Progress</span>
            <span className='font-semibold text-foreground'>{percent}%</span>
          </div>
          <Progress value={percent} />
          <p className='text-xs text-muted-foreground'>{stage}</p>
        </div>
        <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6'>
          <StatMini
            label='Checked'
            value={checkedCount}
            className='bg-surface-secondary text-foreground'
          />
          <StatMini
            label='Available'
            value={availableCount}
            className='bg-success-soft/60 text-success-text'
          />
          <StatMini
            label='Unavailable'
            value={unavailableCount}
            className='bg-danger-soft/60 text-danger-text'
          />
          <StatMini
            label='Unverified'
            value={unverifiedCount}
            className='bg-warning-soft/60 text-warning-text'
          />
          <StatMini
            label='Imported'
            value={job.importedCount}
            className='bg-success-soft/60 text-success-text'
          />
          <StatMini
            label='Skipped'
            value={skippedCount}
            className='bg-surface-secondary text-muted-foreground'
          />
        </div>
        <div className='flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground'>
          <span>
            Duplicates:{" "}
            <span className='font-medium text-foreground'>
              {job.duplicateCount ?? 0}
            </span>
          </span>
          <span>
            Failed:{" "}
            <span className='font-medium text-foreground'>
              {job.failedCount}
            </span>
          </span>
        </div>
        {unavailableCount > 0 && (
          <div className='rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text'>
            {unavailableCount === 1 ?
              `Product unavailable for delivery to ${destination?.name ?? job.destinationCountry ?? "your destination"} — Skipped.`
            : `${unavailableCount} products unavailable for delivery to ${destination?.name ?? job.destinationCountry ?? "your destination"} — Skipped.`
            }
          </div>
        )}
        {unverifiedCount > 0 && (
          <div className='rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-text'>
            {unverifiedCount} product{unverifiedCount === 1 ? "" : "s"} could
            not be verified for delivery to{" "}
            {destination?.name ?? job.destinationCountry ?? "your destination"}.
            These were not imported.
          </div>
        )}
        {job.errorMessage && (
          <div
            className={cn(
              "rounded-lg border px-3 py-2 text-sm",
              job.status === "FAILED" ?
                "border-danger/30 bg-danger-soft text-danger-text"
              : "border-border bg-surface-secondary text-foreground",
            )}>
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
              <StopCircle className='mr-2 h-4 w-4' /> Cancel Import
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
  className,
}: {
  label: string;
  value: number;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg px-3 py-3 text-center", className)}>
      <div className='text-xs font-medium opacity-80'>{label}</div>
      <div className='mt-1 text-xl font-bold tracking-tight'>{value}</div>
    </div>
  );
}

function EmptyImportCard() {
  return (
    <Card className='flex min-h-[260px] flex-col items-center justify-center border-dashed border-border-strong bg-card text-center'>
      <div className='flex h-12 w-12 items-center justify-center rounded-xl bg-surface-secondary text-muted-foreground'>
        <Download className='h-6 w-6' aria-hidden='true' />
      </div>
      <h3 className='mt-4 text-base font-semibold text-foreground'>
        No active import
      </h3>
      <p className='mt-1 max-w-xs text-sm text-muted-foreground'>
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
