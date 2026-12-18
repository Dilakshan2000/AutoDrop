"use client";

import * as React from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";

interface SidebarItem {
  href: string;
  label: string;
  icon: string;
  group?: string;
}

interface SidebarProps {
  items: SidebarItem[];
  icons: Record<string, React.ReactNode>;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const COLLAPSE_KEY = "autodrop-sidebar-collapsed";

const GROUP_ORDER = ["Workspace", "Catalog", "System"];

export function Sidebar({
  items,
  icons,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [collapsed, setCollapsed] = React.useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  });
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  React.useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore storage failures
    }
  }, [collapsed]);

  async function handleLogout() {
    try {
      await api.post("/auth/logout");
      localStorage.removeItem("ali_ds_token");
    } catch {
      // ignore - still clear local state
    }
    qc.clear();
    navigate("/login", { replace: true });
  }

  const groups = React.useMemo(() => {
    const map = new Map<string, SidebarItem[]>();
    for (const item of items) {
      const key = item.group ?? "Workspace";
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    const ordered: { name: string; items: SidebarItem[] }[] = [];
    for (const name of GROUP_ORDER) {
      const list = map.get(name);
      if (list?.length) ordered.push({ name, items: list });
    }
    for (const [name, list] of map) {
      if (!GROUP_ORDER.includes(name)) ordered.push({ name, items: list });
    }
    return ordered;
  }, [items]);

  return (
    <aside
      aria-label='Primary navigation'
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex w-64 flex-shrink-0 flex-col border-r border-white/5 bg-sidebar text-sidebar-foreground transition-[width,transform,visibility] duration-200 ease-out md:static md:z-auto md:translate-x-0",
        mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full md:visible",
        collapsed ? "md:w-[72px]" : "md:w-64"
      )}>
      {/* Brand */}
      <div
        className={cn(
          "relative flex h-16 items-center border-b border-white/5 px-4",
          collapsed ? "md:justify-center md:px-2" : "justify-between"
        )}>
        <div className='flex min-w-0 items-center gap-3'>
          <div className='flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm'>
            <Boxes className='h-5 w-5' aria-hidden='true' />
          </div>
          {!collapsed && (
            <div className='min-w-0'>
              <div className='truncate text-[15px] font-bold leading-tight tracking-tight text-white'>
                Auto<span className='text-sidebar-active'>Drop</span>
              </div>
              <div className='truncate text-[11px] leading-tight text-sidebar-muted'>
                Dropshipping Suite
              </div>
            </div>
          )}
        </div>

        {/* Desktop collapse */}
        <button
          type='button'
          onClick={() => setCollapsed((c) => !c)}
          className={cn(
            "hidden h-8 w-8 items-center justify-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-active md:flex",
            collapsed
              ? "md:absolute md:-right-3 md:top-[22px] md:z-20 md:h-6 md:w-6 md:rounded-full md:border md:border-border md:bg-card md:text-muted-foreground md:shadow-sm md:hover:bg-accent md:hover:text-foreground"
              : "rounded-lg text-sidebar-muted hover:bg-white/10 hover:text-white"
          )}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? (
            <ChevronRight className='h-4 w-4' />
          ) : (
            <ChevronLeft className='h-4 w-4' />
          )}
        </button>

        {/* Mobile close */}
        <button
          type='button'
          onClick={onCloseMobile}
          className='flex h-8 w-8 items-center justify-center rounded-lg text-sidebar-muted transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-active md:hidden'
          aria-label='Close navigation'>
          <X className='h-4 w-4' />
        </button>
      </div>

      {/* Navigation */}
      <nav className='scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 py-4'>
        {groups.map((group) => (
          <div key={group.name} className='space-y-1'>
            {!collapsed && (
              <div className='px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted/70'>
                {group.name}
              </div>
            )}
            {collapsed && (
              <div className='mx-auto mb-1 h-px w-8 bg-white/10' aria-hidden='true' />
            )}
            {group.items.map((item) => {
              const isActive = location.pathname === item.href;
              const Icon = icons[item.icon];
              return (
                <NavLink
                  key={item.href}
                  to={item.href}
                  onClick={onCloseMobile}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-active",
                    isActive
                      ? "bg-white/10 text-white"
                      : "text-sidebar-muted hover:bg-white/5 hover:text-white",
                    collapsed && "justify-center px-0 py-2.5"
                  )}
                  aria-label={item.label}
                  title={collapsed ? item.label : undefined}>
                  {isActive && (
                    <span
                      className='absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-sidebar-active'
                      aria-hidden='true'
                    />
                  )}
                  <span
                    className={cn(
                      "flex h-5 w-5 flex-shrink-0 items-center justify-center transition-colors [&>svg]:h-[18px] [&>svg]:w-[18px]",
                      isActive
                        ? "text-sidebar-active"
                        : "text-sidebar-muted group-hover:text-white"
                    )}>
                    {Icon}
                  </span>
                  {!collapsed && <span className='truncate'>{item.label}</span>}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className='border-t border-white/5 p-3'>
        <button
          onClick={handleLogout}
          className={cn(
            "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-muted transition-colors duration-150 hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-active",
            collapsed && "justify-center px-0"
          )}
          aria-label='Sign out'
          title={collapsed ? "Sign out" : undefined}>
          <LogOut className='h-[18px] w-[18px] flex-shrink-0' />
          {!collapsed && <span>Sign out</span>}
        </button>
        {!collapsed && (
          <div className='mt-2 px-3 text-[11px] leading-4 text-sidebar-muted/70'>
            AliExpress Dropshipping Research Tool
          </div>
        )}
      </div>
    </aside>
  );
}
