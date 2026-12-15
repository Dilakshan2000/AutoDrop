"use client";

import * as React from "react";
import { useDashboardStats } from "@/services/api-hooks";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts";
import {
  TrendingUp,
  TrendingDown,
  Package,
  FileSpreadsheet,
  History,
  Clock,
} from "lucide-react";

export function DashboardPage() {
  const { data, isLoading } = useDashboardStats();

  if (isLoading) {
    return (
      <div className='flex h-full items-center justify-center text-muted-foreground'>
        Loading dashboard...
      </div>
    );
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
      <div className='flex flex-col md:flex-row md:items-center md:justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-foreground'>Dashboard</h1>
          <p className='text-muted-foreground'>
            Overview of your imported products and import activity.
          </p>
        </div>
      </div>

      {/* Stats row */}
      <div className='grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6'>
        <StatCard
          title='Total Products'
          value={stats.totalProducts}
          icon={Package}
          trend={stats.totalProducts > 0 ? "+12%" : undefined}
          trendPositive
        />
        <StatCard
          title='Total Imported'
          value={stats.totalImported}
          icon={FileSpreadsheet}
          trend={stats.totalImported > 0 ? "+8%" : undefined}
          trendPositive
        />
        <StatCard
          title='Avg Rating'
          value={Number(stats.avgRating ?? 0).toFixed(1)}
          suffix='/5'
          icon={Clock}
          trend={Number(stats.avgRating) > 0 ? "+0.3" : undefined}
          trendPositive
        />
        <StatCard
          title='Avg Price'
          value={Number(stats.avgPrice ?? 0).toFixed(2)}
          suffix=' USD'
          icon={History}
          trend={Number(stats.avgPrice) > 0 ? "-5%" : undefined}
          trendPositive={false}
        />
      </div>

      <div className='grid grid-cols-1 lg:grid-cols-3 gap-6'>
        {/* Left: charts */}
        <div className='lg:col-span-2 space-y-6'>
          <RatingDistributionChart data={ratingDistribution} />
          <ActivityChart />
        </div>

        {/* Right: quick stats */}
        <div className='space-y-6'>
          <QuickStatCard
            title='Free Shipping Products'
            value={stats.freeShippingProducts}
            icon={TrendingUp}
            description='Products with free shipping to destination'
          />
          <QuickStatCard
            title='API Requests (Success)'
            value={stats.successfulApiRequests}
            icon={TrendingUp}
            description='Successful AliExpress API calls'
            variant='success'
          />
          <QuickStatCard
            title='API Requests (Failed)'
            value={stats.failedApiRequests}
            icon={TrendingDown}
            description='Failed AliExpress API calls'
            variant='destructive'
          />
        </div>
      </div>

      {/* Recent imports */}
      <div className='border bg-card rounded-lg shadow-sm'>
        <div className='flex items-center justify-between p-6 border-b'>
          <h2 className='text-lg font-semibold text-foreground'>
            Recent Import Jobs
          </h2>
          <button className='text-sm text-primary hover:underline'>
            View all
          </button>
        </div>
        <div className='overflow-hidden'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className='w-32'>Job ID</TableHead>
                <TableHead>Keyword / Category</TableHead>
                <TableHead className='text-center w-20'>Requested</TableHead>
                <TableHead className='text-center w-20'>Imported</TableHead>
                <TableHead className='text-center w-20'>Failed</TableHead>
                <TableHead className='text-center w-32'>Status</TableHead>
                <TableHead className='text-right w-48'>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentImports.length === 0 ?
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className='text-center py-8 text-muted-foreground'>
                    No import jobs yet. Start by researching and importing
                    products.
                  </TableCell>
                </TableRow>
              : recentImports.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className='font-mono text-xs text-muted-foreground'>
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
                    <TableCell className='text-center text-foreground'>
                      {job.importedCount}
                    </TableCell>
                    <TableCell className='text-center text-muted-foreground'>
                      {job.failedCount}
                    </TableCell>
                    <TableCell className='text-center'>
                      <Badge
                        variant={
                          job.status === "COMPLETED" ? "success" : "default"
                        }>
                        {job.status}
                      </Badge>
                    </TableCell>
                    <TableCell className='text-right text-muted-foreground text-sm'>
                      {new Date(job.createdAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                ))
              }
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  suffix,
  icon: Icon,
  trend,
  trendPositive = true,
}: {
  title: string;
  value: number | string;
  suffix?: string;
  icon: React.ElementType;
  trend?: string;
  trendPositive?: boolean;
}) {
  return (
    <Card>
      <CardHeader className='flex flex-row items-center justify-between space-y-0 pb-2'>
        <CardTitle className='text-sm font-medium text-muted-foreground'>
          {title}
        </CardTitle>
        <Icon className='h-4 w-4 text-muted-foreground' />
      </CardHeader>
      <CardContent>
        <div className='text-2xl font-bold text-foreground'>
          {value}
          {suffix ?? ""}
        </div>
        {trend && (
          <p
            className={
              trendPositive ?
                "text-xs mt-1 text-green-600"
              : "text-xs mt-1 text-red-600"
            }>
            {trend} vs last month
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function QuickStatCard({
  title,
  value,
  icon: Icon,
  description,
  variant = "default",
}: {
  title: string;
  value: number;
  icon: React.ElementType;
  description: string;
  variant?: "default" | "success" | "destructive";
}) {
  const variantColors: Record<string, string> = {
    default: "text-foreground",
    success: "text-green-600",
    destructive: "text-red-600",
  };
  return (
    <Card className='p-4'>
      <div className='flex items-center justify-between'>
        <div>
          <p className='text-sm text-muted-foreground'>{title}</p>
          <p className='text-lg font-bold text-foreground'>{value}</p>
          <p className='text-xs text-muted-foreground'>{description}</p>
        </div>
        <div className='p-2 rounded-md bg-muted/50'>
          <Icon className='h-5 w-5' style={{ color: variantColors[variant] }} />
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
    <Card>
      <CardHeader>
        <CardTitle className='text-sm font-medium'>
          Rating Distribution
        </CardTitle>
        <CardDescription className='text-xs'>
          Products by star rating
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className='h-64 w-full'>
          <ResponsiveContainer width='100%' height='100%'>
            <BarChart data={sorted}>
              <CartesianGrid
                strokeDasharray='3 3'
                vertical={false}
                className='stroke-[hsl(var(--border))]'
              />
              <XAxis
                dataKey='rating'
                label={{ value: "Rating", position: "bottom", offset: 0 }}
              />
              <YAxis hide />
              <Tooltip />
              <Bar
                dataKey='count'
                fill='var(--primary)'
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

function ActivityChart() {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
  const data = months.map((m) => ({
    month: m,
    imports: Math.floor(Math.random() * 20) + 5,
    products: Math.floor(Math.random() * 50) + 10,
  }));
  return (
    <Card>
      <CardHeader>
        <CardTitle className='text-sm font-medium'>Import Activity</CardTitle>
        <CardDescription className='text-xs'>
          Imports and products over time
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className='h-64 w-full'>
          <ResponsiveContainer width='100%' height='100%'>
            <AreaChart data={data}>
              <defs>
                <linearGradient id='colorImports' x1='0' y1='0' x2='0' y2='1'>
                  <stop offset='5%' stopColor='#4ade80' stopOpacity={0.8} />
                  <stop offset='95%' stopColor='#4ade80' stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray='3 3'
                className='stroke-[hsl(var(--border))]'
              />
              <XAxis dataKey='month' />
              <YAxis hide />
              <Tooltip />
              <Area
                type='monotone'
                dataKey='imports'
                stroke='#4ade80'
                fillOpacity={1}
                fill='url(#colorImports)'
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
