"use client";

import { Link } from "react-router-dom";
import { useDashboardStats } from "@/services/api-hooks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ArrowRight,
  CircleDollarSign,
  FileSpreadsheet,
  Package,
  Star,
  Truck,
  CheckCircle2,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export function DashboardPage() {
  const { data, isLoading } = useDashboardStats();

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  const stats = data?.stats ?? {
    totalProducts: 0,
    totalImported: 0,
    totalExported: 0,
    freeShippingProducts: 0,
    avgRating: 0,
    avgPrice: 0,
    successfulApiRequests: 0,
    failedApiRequests: 0,
  };
  const recentImports = data?.recentImports ?? [];
  const ratingDistribution = data?.ratingDistribution ?? [];

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Dashboard'
        description='Overview of your product research, imports and AliExpress API activity.'
      />

      {/* KPI row */}
      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        <KpiCard
          title='Total Products'
          value={stats.totalProducts}
          icon={Package}
          tone='primary'
        />
        <KpiCard
          title='Total Imported'
          value={stats.totalImported}
          icon={FileSpreadsheet}
          tone='info'
        />
        <KpiCard
          title='Avg Rating'
          value={Number(stats.avgRating ?? 0).toFixed(1)}
          suffix='/ 5'
          icon={Star}
          tone='warning'
        />
        <KpiCard
          title='Avg Price'
          value={Number(stats.avgPrice ?? 0).toFixed(2)}
          suffix='USD'
          icon={CircleDollarSign}
          tone='success'
        />
      </div>

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-3'>
        {/* Rating distribution */}
        <div className='lg:col-span-2'>
          <RatingDistributionChart data={ratingDistribution} />
        </div>

        {/* Quick stats */}
        <div className='space-y-4'>
          <QuickStatCard
            title='Free Shipping Products'
            value={stats.freeShippingProducts}
            icon={Truck}
            description='Products with free shipping to destination'
            tone='primary'
          />
          <QuickStatCard
            title='API Requests (Success)'
            value={stats.successfulApiRequests}
            icon={CheckCircle2}
            description='Successful AliExpress API calls'
            tone='success'
          />
          <QuickStatCard
            title='API Requests (Failed)'
            value={stats.failedApiRequests}
            icon={XCircle}
            description='Failed AliExpress API calls'
            tone='danger'
          />
        </div>
      </div>

      {/* Recent imports */}
      <Card className='overflow-hidden'>
        <CardHeader className='flex flex-row items-center justify-between space-y-0 border-b border-border p-5'>
          <div>
            <CardTitle>Recent Import Jobs</CardTitle>
            <p className='mt-1 text-sm text-muted-foreground'>
              Your latest AliExpress product import batches
            </p>
          </div>
          <Link
            to='/history'
            className='inline-flex items-center gap-1 rounded-md text-sm font-medium text-primary-text transition-colors hover:text-primary-active'>
            View all <ArrowRight className='h-4 w-4' />
          </Link>
        </CardHeader>
        <CardContent className='p-0'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className='w-40'>Job ID</TableHead>
                <TableHead>Keyword / Category</TableHead>
                <TableHead className='w-24 text-center'>Requested</TableHead>
                <TableHead className='w-24 text-center'>Imported</TableHead>
                <TableHead className='w-20 text-center'>Failed</TableHead>
                <TableHead className='w-36 text-center'>Status</TableHead>
                <TableHead className='w-36 text-right'>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentImports.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className='py-12 text-center text-muted-foreground'>
                    No import jobs yet. Start by researching and importing
                    products.
                  </TableCell>
                </TableRow>
              ) : (
                recentImports.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className='max-w-[160px] truncate font-mono text-xs text-muted-foreground'>
                      {job.id}
                    </TableCell>
                    <TableCell>
                      <div className='font-medium text-foreground'>
                        {job.keyword ?? job.categoryName ?? "—"}
                      </div>
                    </TableCell>
                    <TableCell className='text-center text-muted-foreground'>
                      {job.requestedCount}
                    </TableCell>
                    <TableCell className='text-center font-medium text-foreground'>
                      {job.importedCount}
                    </TableCell>
                    <TableCell className='text-center text-muted-foreground'>
                      {job.failedCount}
                    </TableCell>
                    <TableCell className='text-center'>
                      <StatusBadge status={job.status} />
                    </TableCell>
                    <TableCell className='text-right text-sm text-muted-foreground'>
                      {new Date(job.createdAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

const TONE_TILE: Record<string, string> = {
  primary: "bg-primary/10 text-primary-text",
  info: "bg-info-soft text-info-text",
  success: "bg-success-soft text-success-text",
  warning: "bg-warning-soft text-warning-text",
  danger: "bg-danger-soft text-danger-text",
};

function KpiCard({
  title,
  value,
  suffix,
  icon: Icon,
  tone,
}: {
  title: string;
  value: number | string;
  suffix?: string;
  icon: LucideIcon;
  tone: keyof typeof TONE_TILE;
}) {
  return (
    <Card className='p-5'>
      <div className='flex items-start justify-between gap-3'>
        <div className='min-w-0'>
          <p className='text-sm font-medium text-muted-foreground'>{title}</p>
          <p className='mt-2 text-3xl font-bold tracking-tight text-foreground'>
            {value}
            {suffix && (
              <span className='ml-1 text-sm font-medium text-muted-foreground'>
                {suffix}
              </span>
            )}
          </p>
        </div>
        <div
          className={cn(
            "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg",
            TONE_TILE[tone]
          )}>
          <Icon className='h-5 w-5' aria-hidden='true' />
        </div>
      </div>
    </Card>
  );
}

function QuickStatCard({
  title,
  value,
  icon: Icon,
  description,
  tone,
}: {
  title: string;
  value: number;
  icon: LucideIcon;
  description: string;
  tone: keyof typeof TONE_TILE;
}) {
  return (
    <Card className='p-4'>
      <div className='flex items-center justify-between gap-3'>
        <div className='min-w-0'>
          <p className='text-sm text-muted-foreground'>{title}</p>
          <p className='mt-1 text-2xl font-bold tracking-tight text-foreground'>
            {value}
          </p>
          <p className='mt-0.5 text-xs text-muted-foreground'>{description}</p>
        </div>
        <div
          className={cn(
            "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg",
            TONE_TILE[tone]
          )}>
          <Icon className='h-5 w-5' aria-hidden='true' />
        </div>
      </div>
    </Card>
  );
}

function RatingDistributionChart({
  data,
}: {
  data: { rating: number; count: number }[];
}) {
  const sorted = [...data].sort((a, b) => a.rating - b.rating);
  return (
    <Card className='h-full'>
      <CardHeader>
        <CardTitle>Rating Distribution</CardTitle>
        <p className='text-sm text-muted-foreground'>
          Imported products grouped by star rating
        </p>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <div className='flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface-secondary/50 text-center text-sm text-muted-foreground'>
            No rating data yet.
            <span className='mt-1 text-xs'>
              Import products to see their rating distribution.
            </span>
          </div>
        ) : (
          <div className='h-64 w-full'>
            <ResponsiveContainer width='100%' height='100%'>
              <BarChart
                data={sorted}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray='3 3'
                  vertical={false}
                  stroke='rgb(var(--border))'
                />
                <XAxis
                  dataKey='rating'
                  tick={{ fill: "rgb(var(--muted-foreground))", fontSize: 12 }}
                  tickLine={false}
                  axisLine={{ stroke: "rgb(var(--border))" }}
                />
                <YAxis
                  tick={{ fill: "rgb(var(--muted-foreground))", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ fill: "rgb(var(--muted) / 0.6)" }}
                  contentStyle={{
                    background: "rgb(var(--card))",
                    border: "1px solid rgb(var(--border))",
                    borderRadius: 8,
                    color: "rgb(var(--foreground))",
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey='count'
                  name='Products'
                  fill='rgb(var(--primary))'
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className='space-y-6'>
      <div className='space-y-2'>
        <div className='h-8 w-48 animate-pulse rounded-md bg-muted' />
        <div className='h-4 w-80 max-w-full animate-pulse rounded-md bg-muted' />
      </div>
      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className='p-5'>
            <div className='h-4 w-24 animate-pulse rounded bg-muted' />
            <div className='mt-3 h-8 w-20 animate-pulse rounded bg-muted' />
          </Card>
        ))}
      </div>
      <div className='grid grid-cols-1 gap-6 lg:grid-cols-3'>
        <Card className='lg:col-span-2'>
          <CardHeader>
            <div className='h-5 w-40 animate-pulse rounded bg-muted' />
          </CardHeader>
          <CardContent>
            <div className='h-64 w-full animate-pulse rounded-lg bg-muted' />
          </CardContent>
        </Card>
        <div className='space-y-4'>
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className='p-4'>
              <div className='h-4 w-32 animate-pulse rounded bg-muted' />
              <div className='mt-2 h-7 w-16 animate-pulse rounded bg-muted' />
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
