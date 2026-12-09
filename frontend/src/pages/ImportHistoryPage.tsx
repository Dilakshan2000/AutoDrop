"use client";

import * as React from "react";
import { useImportJobs } from "@/services/api-hooks";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { History, ChevronLeft, RefreshCw } from "lucide-react";

export function ImportHistoryPage() {
  const [limit, setLimit] = React.useState(20);
  const [offset, setOffset] = React.useState(0);
  const { data, isPending, refetch } = useImportJobs(limit, offset);

  const jobs = data?.jobs ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Import History</h1>
          <p className="text-muted-foreground">View and manage your product import jobs.</p>
        </div>
        <Button onClick={() => refetch()} size="sm">
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </Button>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-4">
            <Label htmlFor="limit" className="text-xs text-muted-foreground">
              Per page
            </Label>
            <Button variant="outline" size="sm" onClick={() => setLimit(20)}>
              20
            </Button>
            <Button variant="outline" size="sm" onClick={() => setLimit(50)}>
              50
            </Button>
            <Button variant="outline" size="sm" onClick={() => setLimit(100)}>
              100
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-48">Job ID</TableHead>
              <TableHead>Keyword / Category</TableHead>
              <TableHead className="text-right w-24">Requested</TableHead>
              <TableHead className="text-right w-24">Retrieved</TableHead>
              <TableHead className="text-right w-24">Processed</TableHead>
              <TableHead className="text-right w-24">Imported</TableHead>
              <TableHead className="text-right w-24">Duplicates</TableHead>
              <TableHead className="text-right w-24">Failed</TableHead>
              <TableHead className="w-32">Status</TableHead>
              <TableHead className="text-right w-48">Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                  Loading history...
                </TableCell>
              </TableRow>
            )}
            {jobs.length === 0 && !isPending && (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                  No import jobs yet.
                </TableCell>
              </TableRow>
            )}
            {jobs.map((job) => (
              <TableRow key={job.id}>
                <TableCell className="font-mono text-xs text-muted-foreground">{job.id}</TableCell>
                <TableCell className="font-medium text-foreground">
                  {job.keyword ?? job.categoryName ?? "—"}
                </TableCell>
                <TableCell className="text-right text-muted-foreground">{job.requestedCount}</TableCell>
                <TableCell className="text-right text-muted-foreground">{job.retrievedCount ?? job.importedCount}</TableCell>
                <TableCell className="text-right text-muted-foreground">{job.processedCount ?? job.importedCount}</TableCell>
                <TableCell className="text-right text-foreground">{job.importedCount}</TableCell>
                <TableCell className="text-right text-muted-foreground">{job.duplicateCount ?? 0}</TableCell>
                <TableCell className="text-right text-muted-foreground">{job.failedCount}</TableCell>
                <TableCell className="text-center">
                  <Badge variant={job.status === "COMPLETED" ? "success" : "default"}>
                    {job.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">
                  {new Date(job.createdAt).toLocaleString()}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <div className="text-xs text-muted-foreground">
          Showing {offset + 1} to {Math.min(offset + limit, total)} of {total} jobs
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(offset - limit, 0))}
          >
            <ChevronLeft className="h-4 w-4" /> Previous
          </Button>
          <Button variant="outline" size="sm" disabled={true}>
            {Math.floor(offset / limit) + 1} / {totalPages}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={offset + limit >= total}
            onClick={() => setOffset(offset + limit)}
          >
            Next <History className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}