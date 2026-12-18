"use client";

import { useLocation } from "react-router-dom";
import { ChevronRight, Menu, Moon, Sun, User as UserIcon } from "lucide-react";
import { useMe } from "@/services/api-hooks";
import { useTheme } from "@/hooks/use-theme";
import { Button } from "@/components/ui/button";

const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/research": "Product Research",
  "/import": "Product Importer",
  "/products": "Imported Products",
  "/exports": "CSV Exports",
  "/categories": "Categories",
  "/settings": "API Settings",
  "/history": "Import History",
  "/logs": "System Logs",
};

function initials(nameOrEmail: string): string {
  const value = nameOrEmail.trim();
  if (!value) return "A";
  const parts = value.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return value.slice(0, 2).toUpperCase();
}

interface HeaderProps {
  onOpenSidebar: () => void;
}

export function Header({ onOpenSidebar }: HeaderProps) {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { data: me } = useMe();

  const title = PAGE_TITLES[location.pathname] ?? "AutoDrop";
  const user = me?.user;
  const displayName = user?.name?.trim() || user?.email || "Account";

  return (
    <header className='sticky top-0 z-30 flex h-16 flex-shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 md:px-6'>
      <div className='flex min-w-0 items-center gap-3'>
        <Button
          type='button'
          variant='ghost'
          size='icon'
          onClick={onOpenSidebar}
          className='h-9 w-9 md:hidden'
          aria-label='Open navigation'>
          <Menu className='h-5 w-5' />
        </Button>
        <nav aria-label='Breadcrumb' className='flex min-w-0 items-center gap-1.5 text-sm'>
          <span className='hidden text-muted-foreground sm:inline'>AutoDrop</span>
          <ChevronRight
            className='hidden h-4 w-4 flex-shrink-0 text-muted-foreground/60 sm:block'
            aria-hidden='true'
          />
          <span className='truncate font-semibold text-foreground'>{title}</span>
        </nav>
      </div>

      <div className='flex flex-shrink-0 items-center gap-2'>
        <Button
          type='button'
          variant='ghost'
          size='icon'
          onClick={toggleTheme}
          className='h-9 w-9'
          aria-label={
            theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
          }
          title={theme === "dark" ? "Light mode" : "Dark mode"}>
          {theme === "dark" ? (
            <Sun className='h-[18px] w-[18px]' />
          ) : (
            <Moon className='h-[18px] w-[18px]' />
          )}
        </Button>

        <div className='mx-1 hidden h-6 w-px bg-border sm:block' aria-hidden='true' />

        <div className='flex items-center gap-2.5'>
          <div
            className='flex h-8 w-8 items-center justify-center rounded-full bg-navy text-[11px] font-semibold text-white'
            aria-hidden='true'>
            {user ? initials(displayName) : <UserIcon className='h-4 w-4' />}
          </div>
          <div className='hidden min-w-0 leading-tight sm:block'>
            <div className='max-w-[180px] truncate text-sm font-medium text-foreground'>
              {displayName}
            </div>
            {user?.email && user?.name && (
              <div className='max-w-[180px] truncate text-[11px] text-muted-foreground'>
                {user.email}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
