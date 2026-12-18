"use client";

import * as React from "react";
import { useCategories } from "@/services/api-hooks";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
  Search,
  FolderTree,
  Folder,
  FolderOpen,
  Layers,
  Leaf,
} from "lucide-react";

export function CategoriesPage() {
  const { data: categories, isPending } = useCategories();
  const [search, setSearch] = React.useState("");

  const all = categories ?? [];
  const filtered = all.filter(
    (c) =>
      !search ||
      c.categoryName.toLowerCase().includes(search.toLowerCase()),
  );
  const leafCount = filtered.filter((c) => c.isLeaf).length;
  const branchCount = filtered.length - leafCount;

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Categories'
        description='Browse AliExpress product categories cached for product research.'
      />

      {/* Summary */}
      <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
        <SummaryTile
          label='Total Categories'
          value={all.length}
          icon={FolderTree}
          tone='primary'
        />
        <SummaryTile
          label='Leaf Categories'
          value={
            search ?
              leafCount
            : all.filter((c) => c.isLeaf).length
          }
          icon={Leaf}
          tone='success'
        />
        <SummaryTile
          label='Parent Categories'
          value={
            search ?
              branchCount
            : all.length - all.filter((c) => c.isLeaf).length
          }
          icon={FolderOpen}
          tone='info'
        />
      </div>

      {/* Search */}
      <Card>
        <CardContent className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between'>
          <div className='relative w-full sm:max-w-md'>
            <Search
              className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground'
              aria-hidden='true'
            />
            <Input
              aria-label='Search categories'
              placeholder='Search categories...'
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className='pl-9'
            />
          </div>
          <span className='text-xs text-muted-foreground'>
            Showing{" "}
            <span className='font-semibold text-foreground'>
              {filtered.length}
            </span>{" "}
            of{" "}
            <span className='font-semibold text-foreground'>{all.length}</span>{" "}
            categories
          </span>
        </CardContent>
      </Card>

      {/* Category table */}
      <Card className='overflow-hidden'>
        <CardContent className='p-0'>
          <Table className='min-w-[720px]'>
            <TableHeader>
              <TableRow>
                <TableHead className='w-28'>Category ID</TableHead>
                <TableHead>Category Name</TableHead>
                <TableHead className='w-20 text-center'>Level</TableHead>
                <TableHead className='w-24 text-center'>Leaf</TableHead>
                <TableHead className='w-36 text-right'>Cached At</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending &&
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={`skeleton-${i}`}>
                    <TableCell colSpan={5}>
                      <div className='h-8 w-full animate-pulse rounded-lg bg-muted' />
                    </TableCell>
                  </TableRow>
                ))}
              {filtered.length === 0 && !isPending && (
                <TableRow>
                  <TableCell colSpan={5} className='py-16 text-center'>
                    <div className='flex flex-col items-center gap-2 text-muted-foreground'>
                      <div className='flex h-12 w-12 items-center justify-center rounded-xl bg-surface-secondary'>
                        {search ?
                          <Search className='h-6 w-6 opacity-60' />
                        : <Layers className='h-6 w-6 opacity-60' />}
                      </div>
                      <span className='text-sm font-medium text-foreground'>
                        {search ? "No matching categories" : "No categories found"}
                      </span>
                      <span className='text-xs text-muted-foreground'>
                        {search ?
                          "Try a different search term."
                        : "Categories will appear here once they are cached."}
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              {filtered.map((category) => (
                <TableRow key={category.id}>
                  <TableCell className='font-mono text-xs text-muted-foreground'>
                    {category.categoryId}
                  </TableCell>
                  <TableCell>
                    <div className='flex items-center gap-2.5'>
                      <span
                        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${
                          category.isLeaf ?
                            "bg-ali-soft text-ali-text"
                          : "bg-info-soft text-info-text"
                        }`}>
                        {category.isLeaf ?
                          <Folder className='h-4 w-4' aria-hidden='true' />
                        : <FolderOpen
                            className='h-4 w-4'
                            aria-hidden='true'
                          />
                        }
                      </span>
                      <span className='line-clamp-1 text-sm font-medium text-foreground'>
                        {category.categoryName}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className='text-center text-sm text-muted-foreground'>
                    {category.level != null ?
                      <span className='inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-surface-secondary px-1.5 text-xs font-medium text-foreground'>
                        {category.level}
                      </span>
                    : "—"}
                  </TableCell>
                  <TableCell className='text-center'>
                    <Badge variant={category.isLeaf ? "success" : "secondary"}>
                      {category.isLeaf ? "Yes" : "No"}
                    </Badge>
                  </TableCell>
                  <TableCell className='text-right text-xs text-muted-foreground'>
                    {new Date(category.cachedAt).toLocaleDateString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

const TILE_TONES = {
  primary: "bg-primary/10 text-primary-text",
  success: "bg-success-soft text-success-text",
  info: "bg-info-soft text-info-text",
} as const;

function SummaryTile({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  tone: keyof typeof TILE_TONES;
}) {
  return (
    <Card className='flex items-center justify-between gap-3 p-5'>
      <div>
        <p className='text-sm font-medium text-muted-foreground'>{label}</p>
        <p className='mt-1 text-2xl font-bold tracking-tight text-foreground'>
          {value}
        </p>
      </div>
      <span
        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${TILE_TONES[tone]}`}>
        <Icon className='h-5 w-5' />
      </span>
    </Card>
  );
}
