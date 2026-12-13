"use client";

import * as React from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, LogOut } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";

interface SidebarProps {
  items: { href: string; label: string; icon: string }[];
  icons: Record<string, React.ReactNode>;
}

export function Sidebar({ items, icons }: SidebarProps) {
  const [collapsed, setCollapsed] = React.useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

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

  return (
    <aside
      className={cn(
        "flex flex-col border-r bg-card transition-all duration-300",
        collapsed ? "w-16" : "w-64",
      )}>
      <div className='flex h-16 items-center justify-between px-4 border-b'>
        {!collapsed && (
          <h1 className='text-xl font-bold text-foreground flex items-center gap-2'>
            <span className='text-ds-teal'>DS</span> Research
          </h1>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className='flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors'
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ?
            <ChevronRight className='h-5 w-5' />
          : <ChevronLeft className='h-5 w-5' />}
        </button>
      </div>

      <nav className='flex-1 overflow-y-auto p-3 space-y-1'>
        {items.map((item) => {
          const isActive = location.pathname === item.href;
          const Icon = icons[item.icon];
          return (
            <NavLink
              key={item.href}
              to={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isActive ?
                  "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
                collapsed && "justify-center",
              )}
              title={collapsed ? item.label : undefined}>
              <span className='flex-shrink-0'>{Icon}</span>
              {!collapsed && <span>{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className='p-3 border-t'>
        <button
          onClick={handleLogout}
          className={cn(
            "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
            collapsed && "justify-center",
          )}
          title={collapsed ? "Sign out" : undefined}>
          <LogOut className='h-5 w-5 flex-shrink-0' />
          {!collapsed && <span>Sign out</span>}
        </button>
        {!collapsed && (
          <div className='mt-2 text-xs text-muted-foreground text-center'>
            AliExpress Dropshipping Research Tool
          </div>
        )}
      </div>
    </aside>
  );
}
