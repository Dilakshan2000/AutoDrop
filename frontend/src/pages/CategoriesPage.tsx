"use client";

import * as React from "react";
import { useCategories } from "@/services/api-hooks";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";

export function CategoriesPage() {
  const { data: categories, isPending } = useCategories();
  const [search, setSearch] = React.useState("");

  const filtered = (categories ?? []).filter(
    (c) => !search || c.categoryName.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Categories</h1>
          <p className="text-muted-foreground">Browse AliExpress product categories.</p>
        </div>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex gap-4">
            <div className="relative w-full max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search categories..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Category ID</TableHead>
              <TableHead>Category Name</TableHead>
              <TableHead className="text-center w-20">Level</TableHead>
              <TableHead className="text-center w-24">Leaf</TableHead>
              <TableHead className="text-right w-48">Cached At</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                  Loading categories...
                </TableCell>
              </TableRow>
            )}
            {filtered.length === 0 && !isPending && (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                  No categories found.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((category) => (
              <TableRow key={category.id}>
                <TableCell className="font-mono text-xs text-muted-foreground">{category.categoryId}</TableCell>
                <TableCell className="font-medium text-foreground">{category.categoryName}</TableCell>
                <TableCell className="text-center text-muted-foreground">{category.level ?? "—"}</TableCell>
                <TableCell className="text-center">
                  <Badge variant={category.isLeaf ? "success" : "default"}>
                    {category.isLeaf ? "Yes" : "No"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">
                  {new Date(category.cachedAt).toLocaleDateString()}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}