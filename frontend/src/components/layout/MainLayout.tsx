"use client";

import * as React from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  group?: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "LayoutDashboard", group: "Workspace" },
  { href: "/research", label: "Product Research", icon: "Search", group: "Workspace" },
  { href: "/import", label: "Product Importer", icon: "Download", group: "Workspace" },
  { href: "/products", label: "Imported Products", icon: "Package", group: "Catalog" },
  { href: "/exports", label: "CSV Exports", icon: "FileSpreadsheet", group: "Catalog" },
  { href: "/categories", label: "Categories", icon: "FolderTree", group: "Catalog" },
  { href: "/settings", label: "API Settings", icon: "Settings", group: "System" },
  { href: "/history", label: "Import History", icon: "History", group: "System" },
  { href: "/logs", label: "System Logs", icon: "Activity", group: "System" },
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
  LayoutDashboard: <LayoutDashboard />,
  Search: <Search />,
  Download: <Download />,
  Package: <Package />,
  FileSpreadsheet: <FileSpreadsheet />,
  FolderTree: <FolderTree />,
  Settings: <Settings />,
  History: <History />,
  Activity: <Activity />,
};

export function MainLayout() {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const isAuthPage =
    location.pathname.startsWith("/login") ||
    location.pathname.startsWith("/register");

  React.useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  if (isAuthPage) {
    return <Outlet />;
  }

  return (
    <div className='flex h-screen w-full overflow-hidden bg-background'>
      {mobileOpen && (
        <div
          className='fixed inset-0 z-40 bg-navy-dark/60 backdrop-blur-sm md:hidden'
          onClick={() => setMobileOpen(false)}
          aria-hidden='true'
        />
      )}

      <Sidebar
        items={NAV_ITEMS}
        icons={ICONS}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className='flex min-w-0 flex-1 flex-col overflow-hidden'>
        <Header onOpenSidebar={() => setMobileOpen(true)} />
        <main className='scrollbar-thin flex-1 overflow-y-auto'>
          <div className='mx-auto w-full max-w-[1600px] p-4 md:p-6 lg:p-8'>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
