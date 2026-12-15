"use client";

import * as React from "react";
import { useProductSearch } from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Search, Plus, ArrowRight } from "lucide-react";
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
      <div className='flex flex-col md:flex-row md:items-center md:justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-foreground'>
            Product Research
          </h1>
          <p className='text-muted-foreground'>
            Search AliExpress products and filter by category, price, rating,
            and shipping.
          </p>
        </div>
        <div className='flex items-center gap-2'>
          <Button variant='outline' onClick={() => refetch()} size='sm'>
            <Search className='h-4 w-4 mr-2' /> Refresh
          </Button>
        </div>
      </div>

      {/* Search form */}
      <Card>
        <CardHeader>
          <CardTitle className='text-sm font-medium'>
            Search & Filters
          </CardTitle>
        </CardHeader>
        <CardContent className='space-y-4'>
          <form
            onSubmit={handleSearch}
            className='grid grid-cols-1 md:grid-cols-3 gap-4'>
            <div className='space-y-2'>
              <Label htmlFor='keyword'>Keyword</Label>
              <Input
                id='keyword'
                value={filters.keyword ?? ""}
                onChange={(e) =>
                  setFilters({ ...filters, keyword: e.target.value })
                }
                placeholder='e.g. phone case'
              />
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
            <div className='flex items-end'>
              <Button type='submit'>Search Products</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Results */}
      <div className='flex flex-col lg:flex-row gap-6'>
        <div className='lg:w-3/4 space-y-6'>
          {isPending && (
            <div className='flex items-center justify-center py-8 text-muted-foreground'>
              Searching AliExpress...
            </div>
          )}
          {!isPending && filters.keyword && (
            <div>
              <div className='flex items-center justify-between mb-2'>
                <h2 className='text-lg font-semibold text-foreground'>
                  Search Results ({totalCount} products)
                </h2>
                <span className='text-xs text-muted-foreground'>
                  {products.length} showing
                </span>
              </div>
              <div className='overflow-auto border rounded-lg'>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className='w-24'>Image</TableHead>
                      <TableHead>Product</TableHead>
                      <TableHead className='text-right w-24'>Price</TableHead>
                      <TableHead className='text-center w-20'>Rating</TableHead>
                      <TableHead className='text-center w-20'>Orders</TableHead>
                      <TableHead className='text-center w-20'>
                        Shipping
                      </TableHead>
                      <TableHead className='w-32'>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.length === 0 ?
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className='text-center py-8 text-muted-foreground'>
                          No products found. Try adjusting your filters.
                        </TableCell>
                      </TableRow>
                    : products.map((product) => (
                        <TableRow key={product.productId}>
                          <TableCell className='w-24'>
                            {product.productImage ?
                              <img
                                src={product.productImage}
                                alt=''
                                className='h-16 w-16 rounded object-cover border'
                              />
                            : <div className='h-16 w-16 rounded bg-muted flex items-center justify-center text-muted-foreground text-xs'>
                                No image
                              </div>
                            }
                          </TableCell>
                          <TableCell>
                            <div className='font-medium text-foreground'>
                              {product.productTitle}
                            </div>
                            {product.categoryName && (
                              <div className='text-xs text-muted-foreground'>
                                {product.categoryName}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className='text-right'>
                            <div className='font-medium'>
                              {Number(product.supplierPrice ?? 0).toFixed(2)}{" "}
                              {product.currency ?? "USD"}
                            </div>
                            {(
                              product.shippingPrice != null &&
                              product.shippingPrice > 0
                            ) ?
                              <div className='text-xs text-muted-foreground'>
                                +{product.shippingPrice} shipping
                              </div>
                            : <div className='text-xs text-green-600'>
                                Free shipping
                              </div>
                            }
                          </TableCell>
                          <TableCell className='text-center'>
                            {product.productRating != null ?
                              <span className='font-medium'>
                                {product.productRating}
                              </span>
                            : <span className='text-muted-foreground'>—</span>}
                          </TableCell>
                          <TableCell className='text-center text-muted-foreground'>
                            {product.ordersCount ?? "—"}
                          </TableCell>
                          <TableCell className='text-center text-muted-foreground text-xs'>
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
                              className='w-full'>
                              <ArrowRight className='h-4 w-4 mr-1' /> Import
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    }
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
          {!filters.keyword && (
            <div className='flex h-64 items-center justify-center rounded-lg border border-dashed bg-muted/50 text-muted-foreground'>
              Enter a keyword to search AliExpress products
            </div>
          )}
        </div>

        <div className='lg:w-1/4 space-y-6'>
          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>Bulk Import</CardTitle>
            </CardHeader>
            <CardContent>
              <p className='text-xs text-muted-foreground mb-4'>
                Import up to 100 products at once with progress tracking.
              </p>
              <Button onClick={() => {}} className='w-full'>
                <Plus className='h-4 w-4 mr-2' /> Go to Bulk Importer
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
