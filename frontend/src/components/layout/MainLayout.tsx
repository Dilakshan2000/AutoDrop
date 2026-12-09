"use client";

import * as React from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";

interface NavItem {
  href: string;
  label: string;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "LayoutDashboard" },
  { href: "/research", label: "Product Research", icon: "Search" },
  { href: "/import", label: "Product Importer", icon: "Download" },
  { href: "/products", label: "Imported Products", icon: "Package" },
  { href: "/exports", label: "CSV Exports", icon: "FileSpreadsheet" },
  { href: "/categories", label: "Categories", icon: "FolderTree" },
  { href: "/settings", label: "API Settings", icon: "Settings" },
  { href: "/history", label: "Import History", icon: "History" },
  { href: "/logs", label: "System Logs", icon: "Activity" },
];

import {
  LayoutDashboard,
  Search,
  Download,
  Package,
  FileSpreadsheet,
  FolderTree,
  Settings,
  History,
  Activity,
} from "lucide-react";

const ICONS: Record<string, React.ReactNode> = {
  LayoutDashboard: <LayoutDashboard className="h-5 w-5" />,
  Search: <Search className="h-5 w-5" />,
  Download: <Download className="h-5 w-5" />,
  Package: <Package className="h-5 w-5" />,
  FileSpreadsheet: <FileSpreadsheet className="h-5 w-5" />,
  FolderTree: <FolderTree className="h-5 w-5" />,
  Settings: <Settings className="h-5 w-5" />,
  History: <History className="h-5 w-5" />,
  Activity: <Activity className="h-5 w-5" />,
};

export function MainLayout() {
  const location = useLocation();
  const isAuthPage = location.pathname.startsWith("/login") || location.pathname.startsWith("/register");

  if (isAuthPage) {
    return <Outlet />;
  }

  return (
    <div className="flex h-screen bg-background">
      <Sidebar items={NAV_ITEMS} icons={ICONS} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}