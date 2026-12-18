"use client";

import * as React from "react";
import {
  useProducts,
  useDeleteProduct,
  useDeleteProducts,
  useRemoveDuplicates,
} from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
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
  Download,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Star,
  Package,
} from "lucide-react";

export function ImportedProductsPage() {
  const { toast } = useToast();
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(50);
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  const { data, isPending, refetch } = useProducts({
    page,
    pageSize,
    search: search || undefined,
    category: category || undefined,
  });

  const products = data?.products ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  const isAllSelected =
    products.length > 0 && products.every((p) => selectedIds.has(p.id!));

  const { mutate: deleteProduct } = useDeleteProduct();
  const { mutate: deleteProducts, isPending: deletingAll } =
    useDeleteProducts();
  const { mutateAsync: removeDuplicates, isPending: dedupeBusy } =
    useRemoveDuplicates();

  const handleRemoveDuplicates = async () => {
    try {
      const check = await removeDuplicates(true); // count only
      if (check.duplicates === 0) {
        toast({
          title: "No duplicates",
          description: "Every imported product is unique.",
        });
        return;
      }
      const ok = window.confirm(
        `${check.duplicates} duplicate product(s) found inside the same category (same photo or near-identical title). Keep the oldest copy and delete the rest?`,
      );
      if (!ok) return;
      const done = await removeDuplicates(false);
      toast({
        title: "Duplicates removed",
        description: `${done.deleted} duplicate product(s) deleted.`,
      });
    } catch (err) {
      toast({
        title: "Duplicate cleanup failed",
        description: String((err as any)?.response?.data?.error ?? err),
        variant: "destructive",
      });
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(products.map((p) => p.id!).filter(Boolean)));
    }
  };

  const handleDelete = (id: string) => {
    if (!window.confirm("Delete this product?")) return;
    deleteProduct(id, {
      onSuccess: () => {
        toast({
          title: "Deleted",
          description: "Product removed from your library.",
        });
        refetch();
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      },
      onError: (err) =>
        toast({
          title: "Delete failed",
          description: extractErrorMessage(err),
          variant: "destructive",
        }),
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Delete ${selectedIds.size} selected products?`))
      return;
    deleteProducts(Array.from(selectedIds), {
      onSuccess: () => {
        toast({
          title: "Deleted",
          description: `${selectedIds.size} products removed.`,
        });
        refetch();
        setSelectedIds(new Set());
      },
      onError: (err) =>
        toast({
          title: "Delete failed",
          description: extractErrorMessage(err),
          variant: "destructive",
        }),
    });
  };

  const categories = Array.from(
    new Set(
      products
        .map((p) => p.categoryName)
        .filter((c): c is string => Boolean(c)),
    ),
  );

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Imported Products'
        description='Manage the AliExpress products saved to your library.'
        actions={
          <>
            <Button
              onClick={handleRemoveDuplicates}
              disabled={dedupeBusy}
              variant='outline'>
              <Copy className='mr-2 h-4 w-4' />{" "}
              {dedupeBusy ? "Checking..." : "Remove Duplicates"}
            </Button>
            <Button
              onClick={() => {}}
              disabled={selectedIds.size === 0}
              variant='outline'>
              <Download className='mr-2 h-4 w-4' /> Export Selected
            </Button>
            <Button
              onClick={handleDeleteSelected}
              disabled={selectedIds.size === 0 || deletingAll}
              variant='destructive'>
              {deletingAll ?
                "Deleting..."
              : <>
                  <Trash2 className='mr-2 h-4 w-4' /> Delete Selected
                </>
              }
            </Button>
          </>
        }
      />

      {/* Toolbar */}
      <Card>
        <CardContent className='p-4'>
          <div className='flex flex-col gap-3 md:flex-row md:items-center'>
            <div className='flex w-full flex-col gap-3 sm:flex-row md:w-auto'>
              <div className='relative w-full sm:w-72'>
                <Search
                  className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground'
                  aria-hidden='true'
                />
                <Input
                  id='search'
                  aria-label='Search products'
                  placeholder='Search products...'
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className='pl-9'
                />
              </div>
              <div className='w-full sm:w-52'>
                <Select
                  value={category}
                  onValueChange={(v) => {
                    setCategory(v);
                    setPage(1);
                  }}
                  placeholder='All categories'
                  options={categories.map((c) => ({ value: c, label: c }))}
                />
              </div>
            </div>
            <div className='flex items-center gap-2 md:ml-auto'>
              {selectedIds.size > 0 && (
                <span className='mr-2 hidden text-xs font-medium text-foreground sm:inline'>
                  {selectedIds.size} selected
                </span>
              )}
              <Label
                htmlFor='pageSize'
                className='hidden text-xs text-muted-foreground sm:block'>
                Per page
              </Label>
              <div className='w-24'>
                <Select
                  id='pageSize'
                  value={String(pageSize)}
                  onValueChange={(v) => setPageSize(Number(v))}
                  options={[
                    { value: "20", label: "20" },
                    { value: "50", label: "50" },
                    { value: "100", label: "100" },
                    { value: "200", label: "200" },
                  ]}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card className='overflow-hidden'>
        <CardContent className='p-0'>
          <Table className='min-w-[1040px]'>
            <TableHeader>
              <TableRow>
                <TableHead className='w-10'>
                  <input
                    type='checkbox'
                    aria-label='Select all products on this page'
                    checked={isAllSelected}
                    onChange={handleToggleAll}
                    className='h-4 w-4 cursor-pointer rounded border-border-strong accent-primary'
                  />
                </TableHead>
                <TableHead className='w-20'>Image</TableHead>
                <TableHead className='min-w-[260px]'>Product</TableHead>
                <TableHead className='w-32 text-right'>Supplier Price</TableHead>
                <TableHead className='w-28 text-right'>Shipping</TableHead>
                <TableHead className='w-32 text-right'>Total Cost</TableHead>
                <TableHead className='w-24 text-center'>Rating</TableHead>
                <TableHead className='w-24 text-center'>Orders</TableHead>
                <TableHead className='w-36'>Category</TableHead>
                <TableHead className='w-20 text-right'>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isPending && (
                <>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={`skeleton-${i}`}>
                      <TableCell colSpan={10}>
                        <div className='h-10 w-full animate-pulse rounded-lg bg-muted' />
                      </TableCell>
                    </TableRow>
                  ))}
                </>
              )}
              {products.length === 0 && !isPending && (
                <TableRow>
                  <TableCell colSpan={10} className='py-14 text-center'>
                    <div className='flex flex-col items-center gap-2 text-muted-foreground'>
                      <Package className='h-8 w-8 opacity-50' />
                      <span>No products found. Import some products first.</span>
                    </div>
                  </TableCell>
                </TableRow>
              )}
              {products.map((product) => (
                <TableRow
                  key={product.id}
                  data-state={
                    selectedIds.has(product.id!) ? "selected" : undefined
                  }>
                  <TableHead className='w-10'>
                    <input
                      type='checkbox'
                      aria-label={`Select ${product.productTitle ?? "product"}`}
                      checked={selectedIds.has(product.id!)}
                      onChange={() => handleToggleSelect(product.id!)}
                      className='h-4 w-4 cursor-pointer rounded border-border-strong accent-primary'
                    />
                  </TableHead>
                  <TableCell className='w-20'>
                    {product.productImage ?
                      <img
                        src={product.productImage}
                        alt=''
                        loading='lazy'
                        className='h-12 w-12 rounded-lg border border-border object-cover'
                      />
                    : <div className='flex h-12 w-12 items-center justify-center rounded-lg bg-muted text-[10px] text-muted-foreground'>
                        No image
                      </div>
                    }
                  </TableCell>
                  <TableCell>
                    <div
                      className='line-clamp-2 max-w-sm text-sm font-medium text-foreground'
                      title={product.productTitle ?? undefined}>
                      {product.productTitle}
                    </div>
                    {product.productId && (
                      <div className='mt-0.5 font-mono text-xs text-muted-foreground'>
                        ID: {product.productId}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className='text-right'>
                    {product.supplierPrice != null ?
                      <span className='text-sm font-medium text-foreground'>
                        ${Number(product.supplierPrice).toFixed(2)}
                      </span>
                    : <span className='text-muted-foreground'>—</span>}
                  </TableCell>
                  <TableCell className='text-right'>
                    {product.shippingPrice != null ?
                      <span className='text-sm font-medium text-foreground'>
                        ${Number(product.shippingPrice).toFixed(2)}
                      </span>
                    : <span className='text-muted-foreground'>—</span>}
                  </TableCell>
                  <TableCell className='text-right'>
                    {product.totalCost != null ?
                      <span className='text-sm font-semibold text-foreground'>
                        ${Number(product.totalCost).toFixed(2)}
                      </span>
                    : <span className='text-muted-foreground'>—</span>}
                  </TableCell>
                  <TableCell className='text-center'>
                    {product.productRating != null ?
                      <span className='inline-flex items-center gap-1 text-sm font-medium text-foreground'>
                        <Star className='h-3.5 w-3.5 fill-warning text-warning' />
                        {product.productRating}
                      </span>
                    : <span className='text-muted-foreground'>—</span>}
                  </TableCell>
                  <TableCell className='text-center text-sm text-muted-foreground'>
                    {product.ordersCount ?? "—"}
                  </TableCell>
                  <TableCell>
                    {product.categoryName ?
                      <span className='inline-flex max-w-[140px] truncate rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground'>
                        {product.categoryName}
                      </span>
                    : <span className='text-muted-foreground'>—</span>}
                  </TableCell>
                  <TableCell className='text-right'>
                    <Button
                      variant='ghost'
                      size='icon'
                      title='Delete product'
                      aria-label={`Delete ${product.productTitle ?? "product"}`}
                      onClick={() => handleDelete(product.id!)}
                      className='h-8 w-8 text-muted-foreground hover:bg-danger-soft hover:text-danger-text'>
                      <Trash2 className='h-4 w-4' />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
        <CardFooter className='flex flex-col items-center justify-between gap-3 border-t border-border p-4 sm:flex-row'>
          <div className='text-xs text-muted-foreground'>
            Showing {(page - 1) * pageSize + 1} to{" "}
            {Math.min(page * pageSize, total)} of {total} products
          </div>
          <div className='flex items-center gap-2'>
            <Button
              variant='outline'
              size='sm'
              aria-label='Previous page'
              disabled={page === 1 || isPending}
              onClick={() => setPage((p) => Math.max(p - 1, 1))}>
              <ChevronLeft className='h-4 w-4' />
            </Button>
            <span className='px-2 text-xs font-medium text-muted-foreground'>
              {page} / {totalPages}
            </span>
            <Button
              variant='outline'
              size='sm'
              aria-label='Next page'
              disabled={page === totalPages || isPending}
              onClick={() => setPage((p) => Math.min(p + 1, totalPages))}>
              <ChevronRight className='h-4 w-4' />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}

function extractErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "response" in error) {
    const resp = (error as any).response?.data;
    return resp?.error ?? resp?.message ?? String(error);
  }
  return String(error ?? "An error occurred");
}
