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
      <div className='flex flex-col md:flex-row md:items-center md:justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-foreground'>
            Imported Products
          </h1>
          <p className='text-muted-foreground'>
            Manage your imported AliExpress products.
          </p>
        </div>
        <div className='flex items-center gap-2'>
          <Button
            onClick={handleRemoveDuplicates}
            disabled={dedupeBusy}
            variant='outline'>
            <Copy className='h-4 w-4 mr-2' />{" "}
            {dedupeBusy ? "Checking..." : "Remove Duplicates"}
          </Button>
          <Button
            onClick={() => {}}
            disabled={selectedIds.size === 0}
            variant='outline'>
            <Download className='h-4 w-4 mr-2' /> Export Selected
          </Button>
          <Button
            onClick={handleDeleteSelected}
            disabled={selectedIds.size === 0 || deletingAll}
            variant='destructive'>
            {deletingAll ?
              "Deleting..."
            : <>
                <Trash2 className='h-4 w-4 mr-2' /> Delete Selected
              </>
            }
          </Button>
        </div>
      </div>

      {/* Toolbar */}
      <Card>
        <CardContent className='p-4'>
          <div className='flex flex-col md:flex-row gap-4 items-end md:items-center'>
            <div className='flex flex-col md:flex-row gap-2 w-full md:w-auto'>
              <div className='relative w-full md:w-64'>
                <Search className='absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground' />
                <Input
                  id='search'
                  placeholder='Search products...'
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className='pl-9'
                />
              </div>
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
            <div className='flex items-center gap-2 ml-auto'>
              <Label
                htmlFor='pageSize'
                className='text-xs text-muted-foreground hidden sm:block'>
                Per page
              </Label>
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
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className='p-0'>
          <div className='overflow-auto'>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className='w-10'>
                    <input
                      type='checkbox'
                      checked={isAllSelected}
                      onChange={handleToggleAll}
                      className='h-4 w-4 rounded border-input'
                    />
                  </TableHead>
                  <TableHead className='w-24'>Image</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead className='text-right w-24'>
                    Supplier Price
                  </TableHead>
                  <TableHead className='text-right w-24'>Shipping</TableHead>
                  <TableHead className='text-right w-24'>Total Cost</TableHead>
                  <TableHead className='text-center w-20'>Rating</TableHead>
                  <TableHead className='text-center w-20'>Orders</TableHead>
                  <TableHead className='w-32'>Category</TableHead>
                  <TableHead className='w-48'>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isPending && (
                  <TableRow>
                    <TableCell
                      colSpan={10}
                      className='text-center py-8 text-muted-foreground'>
                      Loading products...
                    </TableCell>
                  </TableRow>
                )}
                {products.length === 0 && !isPending && (
                  <TableRow>
                    <TableCell
                      colSpan={10}
                      className='text-center py-8 text-muted-foreground'>
                      No products found. Import some products first.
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
                        checked={selectedIds.has(product.id!)}
                        onChange={() => handleToggleSelect(product.id!)}
                        className='h-4 w-4 rounded border-input'
                      />
                    </TableHead>
                    <TableCell className='w-24'>
                      {product.productImage ?
                        <img
                          src={product.productImage}
                          alt=''
                          className='h-12 w-12 rounded object-cover border'
                        />
                      : <div className='h-12 w-12 rounded bg-muted flex items-center justify-center text-muted-foreground text-xs'>
                          No image
                        </div>
                      }
                    </TableCell>
                    <TableCell>
                      <div className='font-medium text-foreground'>
                        {product.productTitle}
                      </div>
                      {product.productId && (
                        <div className='text-xs text-muted-foreground'>
                          ID: {product.productId}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className='text-right'>
                      {product.supplierPrice != null ?
                        <span className='font-medium'>
                          ${Number(product.supplierPrice).toFixed(2)}
                        </span>
                      : <span className='text-muted-foreground'>—</span>}
                    </TableCell>
                    <TableCell className='text-right'>
                      {product.shippingPrice != null ?
                        <span className='font-medium'>
                          ${Number(product.shippingPrice).toFixed(2)}
                        </span>
                      : <span className='text-muted-foreground'>—</span>}
                    </TableCell>
                    <TableCell className='text-right'>
                      {product.totalCost != null ?
                        <span className='font-medium'>
                          ${Number(product.totalCost).toFixed(2)}
                        </span>
                      : <span className='text-muted-foreground'>—</span>}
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
                    <TableCell className='text-sm text-muted-foreground'>
                      {product.categoryName ?? "—"}
                    </TableCell>
                    <TableCell className='text-right'>
                      <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => handleDelete(product.id!)}
                        className='w-8 h-8 p-0'>
                        <Trash2 className='h-4 w-4' />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
        <CardFooter className='border-t flex items-center justify-between'>
          <div className='text-xs text-muted-foreground'>
            Showing {(page - 1) * pageSize + 1} to{" "}
            {Math.min(page * pageSize, total)} of {total} products
          </div>
          <div className='flex items-center gap-2'>
            <Button
              variant='outline'
              size='sm'
              disabled={page === 1 || isPending}
              onClick={() => setPage((p) => Math.max(p - 1, 1))}>
              <ChevronLeft className='h-4 w-4' />
            </Button>
            <Button variant='outline' size='sm' disabled={true}>
              {page} / {totalPages}
            </Button>
            <Button
              variant='outline'
              size='sm'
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
