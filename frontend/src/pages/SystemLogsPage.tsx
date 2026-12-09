"use client";

import * as React from "react";
import { useSystemLogs } from "@/services/api-hooks";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Activity, RefreshCw } from "lucide-react";

export function SystemLogsPage() {
  const [level, setLevel] = React.useState("");
  const [source, setSource] = React.useState("");
  const { data, isPending } = useSystemLogs({ limit: 50, offset: 0, level: level || undefined, source: source || undefined });

  const logs = data?.logs ?? [];
  const total = data?.total ?? 0;

  const levels = ["INFO", "WARN", "ERROR", "DEBUG"];
  const sources = ["api-client", "import-job", "csv-export", "settings", "auth"];

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">System Logs</h1>
          <p className="text-muted-foreground">View system activity and debug information.</p>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4 items-end sm:items-center">
            <div className="relative flex-1 sm:w-64">
              <Activity className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search logs..."
                className="pl-9"
              />
            </div>
            <Select
              value={level}
              onValueChange={setLevel}
              placeholder="All levels"
              options={levels.map((l) => ({ value: l, label: l }))}
            />
            <Select
              value={source}
              onValueChange={setSource}
              placeholder="All sources"
              options={sources.map((s) => ({ value: s, label: s }))}
            />
            <Button variant="outline" size="sm">
              <RefreshCw className="h-4 w-4 mr-2" /> Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Level</TableHead>
              <TableHead>Message</TableHead>
              <TableHead className="w-32">Source</TableHead>
              <TableHead className="text-right w-48">Time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                  Loading logs...
                </TableCell>
              </TableRow>
            )}
            {logs.length === 0 && !isPending && (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                  No logs found.
                </TableCell>
              </TableRow>
            )}
            {logs.map((log) => (
              <TableRow key={log.id}>
                <TableCell className="font-medium">
                  <Badge variant={log.level === "ERROR" ? "destructive" : log.level === "WARN" ? "warning" : "default"}>
                    {log.level}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm text-foreground break-words">{log.message}</TableCell>
                <TableCell className="text-xs text-muted-foreground font-mono">{log.source ?? "—"}</TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">
                  {new Date(log.createdAt).toLocaleString()}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="text-xs text-muted-foreground">
        Showing {logs.length} of {total} log entries
      </div>
    </div>
  );
}