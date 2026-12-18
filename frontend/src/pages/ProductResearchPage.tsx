"use client";

import * as React from "react";
import { Link } from "react-router-dom";
import { useProductSearch } from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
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
  RefreshCw,
  ArrowRight,
  Star,
  Plus,
  Package,
} from "lucide-react";
import type { ProductSearchFilters } from "@/types";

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

export function ProductResearchPage() {
  const { toast } = useToast();

  const [filters, setFilters] = React.useState<ProductSearchFilters>({
    keyword: "",
    categoryId: undefined,
    shippingType: "any",
    minRating: undefined,
    minPrice: undefined,
    maxPrice: undefined,
    minOrders: undefined,
    pageSize: 20,
    pageIndex: 1,
  });

  const { data, isPending, refetch } = useProductSearch(
    filters,
    Boolean(filters.keyword),
  );
  const products = data?.products ?? [];
  const totalCount = data?.totalCount ?? 0;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setFilters((f) => ({ ...f, pageIndex: 1 }));
  };

  const handleImportRow = (product: {
    productId: string;
    productTitle: string;
  }) => {
    toast({
      title: "Import started",
      description: `Importing "${product.productTitle}"...`,
    });
  };

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Product Research'
        description='Search AliExpress products and filter by category, price, rating, and shipping.'
        actions={
          <Button variant='outline' onClick={() => refetch()} size='sm'>
            <RefreshCw className='mr-2 h-4 w-4' /> Refresh
          </Button>
        }
      />

      {/* Search form */}
      <Card>
        <CardHeader className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0'>
          <div>
            <CardTitle>Search &amp; Filters</CardTitle>
            <p className='mt-1 text-sm text-muted-foreground'>
              Find winning products from AliExpress suppliers
            </p>
          </div>
          <span className='inline-flex w-fit items-center gap-1.5 rounded-full bg-ali-soft px-2.5 py-1 text-xs font-medium text-ali-text'>
            <span className='h-1.5 w-1.5 rounded-full bg-ali' aria-hidden='true' />
            AliExpress supplier search
          </span>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSearch}
            className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'>
            <div className='space-y-2 sm:col-span-2'>
              <Label htmlFor='keyword'>Keyword</Label>
              <div className='relative'>
                <Search
                  className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground'
                  aria-hidden='true'
                />
                <Input
                  id='keyword'
                  value={filters.keyword ?? ""}
                  onChange={(e) =>
                    setFilters({ ...filters, keyword: e.target.value })
                  }
                  placeholder='e.g. phone case'
                  className='pl-9'
                />
              </div>
            </div>
            <div className='space-y-2'>
              <Label htmlFor='categoryId'>Category</Label>
              <Select
                id='categoryId'
                value={filters.categoryId ?? ""}
                onValueChange={(v) =>
                  setFilters({ ...filters, categoryId: v || undefined })
                }
                placeholder='All categories'
                options={[]}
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
            <div className='flex items-end sm:col-span-2 lg:col-span-4'>
              <Button
                type='submit'
                disabled={isPending}
                className='w-full sm:w-auto lg:ml-auto'>
                <Search className='mr-2 h-4 w-4' /> Search Products
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Results */}
      <div className='grid grid-cols-1 gap-6 lg:grid-cols-12'>
        <div className='space-y-6 lg:col-span-9'>
          {isPending && <ResultsSkeleton />}

          {!isPending && filters.keyword && (
            <Card className='overflow-hidden'>
              <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-border'>
                <div className='flex flex-wrap items-center gap-2'>
                  <CardTitle>Search Results</CardTitle>
                  <Badge variant='secondary'>{totalCount} products</Badge>
                </div>
                <span className='text-xs text-muted-foreground'>
                  {products.length} showing
                </span>
              </CardHeader>
              <CardContent className='p-0'>
                <Table className='min-w-[760px]'>
                  <TableHeader>
                    <TableRow>
                      <TableHead className='w-24'>Image</TableHead>
                      <TableHead className='min-w-[260px]'>Product</TableHead>
                      <TableHead className='w-36 text-right'>
                        Supplier Price
                      </TableHead>
                      <TableHead className='w-24 text-center'>Rating</TableHead>
                      <TableHead className='w-24 text-center'>Orders</TableHead>
                      <TableHead className='w-28 text-center'>Shipping</TableHead>
                      <TableHead className='w-32'>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className='py-12 text-center'>
                          <div className='flex flex-col items-center gap-2 text-muted-foreground'>
                            <Package className='h-8 w-8 opacity-50' />
                            <span>No products found. Try adjusting your filters.</span>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      products.map((product) => (
                        <TableRow key={product.productId}>
                          <TableCell>
                            {product.productImage ? (
                              <img
                                src={product.productImage}
                                alt=''
                                loading='lazy'
                                className='h-14 w-14 rounded-lg border border-border object-cover'
                              />
                            ) : (
                              <div className='flex h-14 w-14 items-center justify-center rounded-lg bg-muted text-[10px] text-muted-foreground'>
                                No image
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <div
                              className='line-clamp-2 max-w-md text-sm font-medium text-foreground'
                              title={product.productTitle ?? undefined}>
                              {product.productTitle}
                            </div>
                            {product.categoryName && (
                              <div className='mt-1 text-xs text-muted-foreground'>
                                {product.categoryName}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className='text-right'>
                            <div className='font-semibold text-foreground'>
                              {Number(product.supplierPrice ?? 0).toFixed(2)}{" "}
                              <span className='text-xs font-normal text-muted-foreground'>
                                {product.currency ?? "USD"}
                              </span>
                            </div>
                            {product.shippingPrice != null &&
                            product.shippingPrice > 0 ? (
                              <div className='text-xs text-muted-foreground'>
                                +{product.shippingPrice} shipping
                              </div>
                            ) : (
                              <div className='text-xs font-medium text-success'>
                                Free shipping
                              </div>
                            )}
                          </TableCell>
                          <TableCell className='text-center'>
                            {product.productRating != null ? (
                              <span className='inline-flex items-center gap-1 text-sm font-medium text-foreground'>
                                <Star className='h-3.5 w-3.5 fill-warning text-warning' />
                                {product.productRating}
                              </span>
                            ) : (
                              <span className='text-muted-foreground'>—</span>
                            )}
                          </TableCell>
                          <TableCell className='text-center text-sm text-muted-foreground'>
                            {product.ordersCount ?? "—"}
                          </TableCell>
                          <TableCell className='text-center text-xs text-muted-foreground'>
                            {product.shippingType || "—"}
                          </TableCell>
                          <TableCell>
                            <Button
                              onClick={() =>
                                handleImportRow({
                                  productId: product.productId,
                                  productTitle: product.productTitle ?? "",
                                })
                              }
                              size='sm'
                              variant='outline'
                              className='w-full'>
                              <ArrowRight className='mr-1 h-4 w-4' /> Import
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {!filters.keyword && !isPending && (
            <div className='flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-border-strong bg-card px-6 text-center'>
              <div className='flex h-12 w-12 items-center justify-center rounded-xl bg-ali-soft text-ali'>
                <Search className='h-6 w-6' aria-hidden='true' />
              </div>
              <h3 className='mt-4 text-base font-semibold text-foreground'>
                Start researching products
              </h3>
              <p className='mt-1 max-w-sm text-sm text-muted-foreground'>
                Enter a keyword above to search AliExpress products and filter
                by price, rating, orders, and shipping.
              </p>
            </div>
          )}
        </div>

        <div className='space-y-6 lg:col-span-3'>
          <Card>
            <CardHeader>
              <CardTitle>Bulk Import</CardTitle>
              <p className='text-sm text-muted-foreground'>
                Import up to 100 products at once with progress tracking.
              </p>
            </CardHeader>
            <CardContent>
              <Button asChild className='w-full'>
                <Link to='/import'>
                  <Plus className='mr-2 h-4 w-4' /> Go to Bulk Importer
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className='bg-surface-secondary/50'>
            <CardContent className='space-y-3 p-5'>
              <div className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>
                Source
              </div>
              <div className='flex items-center gap-2'>
                <span className='inline-flex items-center gap-1.5 rounded-full bg-ali-soft px-2.5 py-1 text-xs font-medium text-ali-text'>
                  <span className='h-1.5 w-1.5 rounded-full bg-ali' aria-hidden='true' />
                  AliExpress
                </span>
                <span className='text-xs text-muted-foreground'>
                  Supplier pricing
                </span>
              </div>
              <p className='text-xs leading-5 text-muted-foreground'>
                Results show supplier price, shipping, rating, and order count to
                help you pick products with healthy margins.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <Card className='overflow-hidden'>
      <CardHeader className='border-b border-border'>
        <div className='h-5 w-40 animate-pulse rounded bg-muted' />
      </CardHeader>
      <CardContent className='divide-y divide-border p-0'>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className='flex items-center gap-4 p-4'>
            <div className='h-14 w-14 animate-pulse rounded-lg bg-muted' />
            <div className='flex-1 space-y-2'>
              <div className='h-4 w-2/3 animate-pulse rounded bg-muted' />
              <div className='h-3 w-1/3 animate-pulse rounded bg-muted' />
            </div>
            <div className='h-4 w-16 animate-pulse rounded bg-muted' />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
