"use client";

import * as React from "react";
import { useImportJobs } from "@/services/api-hooks";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Package,
  ListChecks,
} from "lucide-react";
import { cn } from "@/lib/utils";

const LIMIT_OPTIONS = [20, 50, 100];

export function ImportHistoryPage() {
  const [limit, setLimit] = React.useState(20);
  const [offset, setOffset] = React.useState(0);
  const { data, isPending, refetch } = useImportJobs(limit, offset);

  const jobs = data?.jobs ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / limit);

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Import History'
        description='View and manage your product import jobs.'
        actions={
          <Button onClick={() => refetch()} variant='outline' size='sm'>
            <RefreshCw className='mr-2 h-4 w-4' /> Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between'>
          <div className='flex items-center gap-2 text-sm'>
            <span className='flex h-8 w-8 items-center justify-center rounded-lg bg-info-soft text-info-text'>
              <ListChecks className='h-4 w-4' aria-hidden='true' />
            </span>
            <div>
              <p className='font-medium text-foreground'>Import jobs</p>
              <p className='text-xs text-muted-foreground'>
                {total} total job{total === 1 ? "" : "s"} recorded
              </p>
            </div>
          </div>
          <div
            className='flex flex-wrap items-center gap-2'
            role='group'
            aria-label='Rows per page'>
            <span className='text-xs font-medium text-muted-foreground'>
              Per page
            </span>
            <div className='inline-flex rounded-lg border border-border bg-surface-secondary p-0.5'>
              {LIMIT_OPTIONS.map((n) => (
                <button
                  key={n}
                  type='button'
                  onClick={() => setLimit(n)}
                  aria-pressed={limit === n}
                  className={cn(
                    "h-7 rounded-md px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    limit === n ?
                      "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                  )}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className='overflow-hidden'>
        <CardContent className='p-0'>
          <Table className='min-w-[1080px]'>
            <TableHeader>
              <TableRow>
                <TableHead className='w-48'>Job ID</TableHead>
                <TableHead className='min-w-[160px]'>
                  Keyword / Category
                </TableHead>
                <TableHead className='w-24 text-right'>Requested</TableHead>
                <TableHead className='w-24 text-right'>Retrieved</TableHead>
                <TableHead className='w-24 text-right'>Processed</TableHead>
                <TableHead className='w-24 text-right'>Imported</TableHead>
                <TableHead className='w-24 text-right'>Duplicates</TableHead>
                <TableHead className='w-24 text-right'>Failed</TableHead>
                <TableHead className='w-32'>Status</TableHead>
                <TableHead className='w-44 text-right'>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending &&
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={`skeleton-${i}`}>
                    <TableCell colSpan={10}>
                      <div className='h-9 w-full animate-pulse rounded-lg bg-muted' />
                    </TableCell>
                  </TableRow>
                ))}
              {jobs.length === 0 && !isPending && (
                <TableRow>
                  <TableCell colSpan={10} className='py-16 text-center'>
                    <div className='flex flex-col items-center gap-2 text-muted-foreground'>
                      <div className='flex h-12 w-12 items-center justify-center rounded-xl bg-surface-secondary'>
                        <Package className='h-6 w-6 opacity-60' />
                      </div>
                      <span className='text-sm font-medium text-foreground'>
                        No import jobs yet
                      </span>
                      <span className='text-xs text-muted-foreground'>
                        Start an import from the Product Importer to see it
                        here.
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              {jobs.map((job) => (
                <TableRow key={job.id}>
                  <TableCell className='max-w-[180px] truncate font-mono text-xs text-muted-foreground'>
                    {job.id}
                  </TableCell>
                  <TableCell className='text-sm font-medium text-foreground'>
                    <span className='line-clamp-1'>
                      {job.keyword ?? job.categoryName ?? "—"}
                    </span>
                  </TableCell>
                  <TableCell className='text-right text-sm text-muted-foreground'>
                    {job.requestedCount}
                  </TableCell>
                  <TableCell className='text-right text-sm text-muted-foreground'>
                    {job.retrievedCount ?? job.importedCount}
                  </TableCell>
                  <TableCell className='text-right text-sm text-muted-foreground'>
                    {job.processedCount ?? job.importedCount}
                  </TableCell>
                  <TableCell className='text-right text-sm font-semibold text-foreground'>
                    {job.importedCount}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right text-sm",
                      (job.duplicateCount ?? 0) > 0 ?
                        "font-medium text-warning-text"
                      : "text-muted-foreground",
                    )}>
                    {job.duplicateCount ?? 0}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right text-sm",
                      job.failedCount > 0 ?
                        "font-medium text-danger-text"
                      : "text-muted-foreground",
                    )}>
                    {job.failedCount}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={job.status} />
                  </TableCell>
                  <TableCell className='text-right text-xs text-muted-foreground'>
                    {new Date(job.createdAt).toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className='flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center'>
        <div className='text-xs text-muted-foreground'>
          Showing{" "}
          <span className='font-medium text-foreground'>
            {total === 0 ? 0 : offset + 1}
          </span>{" "}
          to{" "}
          <span className='font-medium text-foreground'>
            {Math.min(offset + limit, total)}
          </span>{" "}
          of <span className='font-medium text-foreground'>{total}</span> jobs
        </div>
        <div className='flex items-center gap-2'>
          <Button
            variant='outline'
            size='sm'
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(offset - limit, 0))}>
            <ChevronLeft className='mr-1 h-4 w-4' /> Previous
          </Button>
          <span className='inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground'>
            {Math.floor(offset / limit) + 1} / {Math.max(totalPages, 1)}
          </span>
          <Button
            variant='outline'
            size='sm'
            disabled={offset + limit >= total}
            onClick={() => setOffset(offset + limit)}>
            Next <ChevronRight className='ml-1 h-4 w-4' />
          </Button>
        </div>
      </div>
    </div>
  );
}
