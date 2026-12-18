"use client";

import * as React from "react";
import { useSystemLogs } from "@/services/api-hooks";
import { Card, CardContent } from "@/components/ui/card";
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
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Activity, RefreshCw, ScrollText } from "lucide-react";

export function SystemLogsPage() {
  const [level, setLevel] = React.useState("");
  const [source, setSource] = React.useState("");
  const { data, isPending, refetch } = useSystemLogs({
    limit: 50,
    offset: 0,
    level: level || undefined,
    source: source || undefined,
  });

  const logs = data?.logs ?? [];
  const total = data?.total ?? 0;

  const levels = ["INFO", "WARN", "ERROR", "DEBUG"];
  const sources = ["api-client", "import-job", "csv-export", "settings", "auth"];

  return (
    <div className='space-y-6'>
      <PageHeader
        title='System Logs'
        description='View system activity and debug information.'
        actions={
          <Button variant='outline' size='sm' onClick={() => refetch()}>
            <RefreshCw className='mr-2 h-4 w-4' /> Refresh
          </Button>
        }
      />

      {/* Filters */}
      <Card>
        <CardContent className='p-4'>
          <div className='flex flex-col gap-3 lg:flex-row lg:items-center'>
            <div className='relative w-full lg:max-w-xs lg:flex-1'>
              <Activity
                className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground'
                aria-hidden='true'
              />
              <Input
                aria-label='Search logs'
                placeholder='Search logs...'
                className='pl-9'
              />
            </div>
            <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-center'>
              <div className='sm:w-44'>
                <Select
                  aria-label='Filter by level'
                  value={level}
                  onValueChange={setLevel}
                  placeholder='All levels'
                  options={levels.map((l) => ({ value: l, label: l }))}
                />
              </div>
              <div className='sm:w-48'>
                <Select
                  aria-label='Filter by source'
                  value={source}
                  onValueChange={setSource}
                  placeholder='All sources'
                  options={sources.map((s) => ({ value: s, label: s }))}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className='overflow-hidden'>
        <CardContent className='p-0'>
          <Table className='min-w-[760px]'>
            <TableHeader>
              <TableRow>
                <TableHead className='w-28'>Level</TableHead>
                <TableHead className='min-w-[280px]'>Message</TableHead>
                <TableHead className='w-36'>Source</TableHead>
                <TableHead className='w-48 text-right'>Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending &&
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`skeleton-${i}`}>
                    <TableCell colSpan={4}>
                      <div className='h-8 w-full animate-pulse rounded-lg bg-muted' />
                    </TableCell>
                  </TableRow>
                ))}
              {logs.length === 0 && !isPending && (
                <TableRow>
                  <TableCell colSpan={4} className='py-16 text-center'>
                    <div className='flex flex-col items-center gap-2 text-muted-foreground'>
                      <div className='flex h-12 w-12 items-center justify-center rounded-xl bg-surface-secondary'>
                        <ScrollText className='h-6 w-6 opacity-60' />
                      </div>
                      <span className='text-sm font-medium text-foreground'>
                        No logs found
                      </span>
                      <span className='text-xs text-muted-foreground'>
                        Try adjusting the level or source filters.
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              {logs.map((log) => (
                <TableRow key={log.id}>
                  <TableCell>
                    <StatusBadge status={log.level} />
                  </TableCell>
                  <TableCell className='text-sm text-foreground'>
                    <span className='break-words'>{log.message}</span>
                  </TableCell>
                  <TableCell className='font-mono text-xs text-muted-foreground'>
                    {log.source ?? "—"}
                  </TableCell>
                  <TableCell className='text-right text-xs text-muted-foreground'>
                    {new Date(log.createdAt).toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className='text-xs text-muted-foreground'>
        Showing{" "}
        <span className='font-medium text-foreground'>{logs.length}</span> of{" "}
        <span className='font-medium text-foreground'>{total}</span> log entries
      </div>
    </div>
  );
}
