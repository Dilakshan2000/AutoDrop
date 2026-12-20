"use client";

import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Globe2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  SUPPORTED_COUNTRIES,
  type CountryOption,
} from "@/lib/countries";

export interface CountrySelectProps {
  id?: string;
  value: string;
  onValueChange: (code: string) => void;
  countries?: readonly CountryOption[];
  disabled?: boolean;
  className?: string;
}

/**
 * Searchable destination-country dropdown.
 * Trigger shows flag + full country name; the panel filters by name or code.
 */
export function CountrySelect({
  id,
  value,
  onValueChange,
  countries = SUPPORTED_COUNTRIES,
  disabled = false,
  className,
}: CountrySelectProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const selected =
    countries.find((country) => country.code === value) ?? countries[0];

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (country) =>
        country.name.toLowerCase().includes(q) ||
        country.code.toLowerCase().includes(q),
    );
  }, [countries, query]);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const commit = (country: CountryOption) => {
    onValueChange(country.code);
    setOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) =>
        Math.min(index + 1, Math.max(filtered.length - 1, 0)),
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const country = filtered[activeIndex];
      if (country) commit(country);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          id={id}
          type='button'
          role='combobox'
          aria-expanded={open}
          aria-haspopup='listbox'
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border-strong bg-card px-3 py-2 text-left text-sm text-foreground shadow-sm transition-colors duration-150 hover:border-muted-foreground/50 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}>
          <span className='flex min-w-0 items-center gap-2'>
            {selected ?
              <>
                <span aria-hidden='true' className='text-base leading-none'>
                  {selected.flag}
                </span>
                <span className='truncate font-medium text-foreground'>
                  {selected.name}
                </span>
                <span className='text-xs text-muted-foreground'>
                  {selected.code}
                </span>
              </>
            : <>
                <Globe2 className='h-4 w-4 text-muted-foreground' />
                <span className='text-muted-foreground'>Select country</span>
              </>
            }
          </span>
          <ChevronDown
            aria-hidden='true'
            className='h-4 w-4 shrink-0 text-muted-foreground'
          />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align='start'
          sideOffset={6}
          collisionPadding={12}
          className='z-[70] w-[var(--radix-popover-trigger-width)] min-w-[260px] overflow-hidden rounded-xl border border-border-strong bg-card p-1.5 text-foreground shadow-xl outline-none'
          onKeyDown={handleKeyDown}>
          <div className='relative mb-1.5'>
            <Search
              aria-hidden='true'
              className='pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground'
            />
            <input
              ref={inputRef}
              type='text'
              role='searchbox'
              aria-label='Search country'
              placeholder='Search country...'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className='h-9 w-full rounded-lg border border-border bg-surface-secondary pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring'
            />
          </div>
          <ul
            role='listbox'
            aria-label='Destination country'
            className='max-h-64 overflow-y-auto'>
            {filtered.length === 0 ?
              <li className='px-3 py-6 text-center text-sm text-muted-foreground'>
                No countries found.
              </li>
            : filtered.map((country, index) => {
                const isSelected = country.code === value;
                const isActive = index === activeIndex;
                return (
                  <li key={country.code} role='none'>
                    <button
                      type='button'
                      role='option'
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => commit(country)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                        isActive ? "bg-surface-secondary" : "hover:bg-surface-secondary",
                        isSelected && "font-semibold text-foreground",
                      )}>
                      <span aria-hidden='true' className='text-base leading-none'>
                        {country.flag}
                      </span>
                      <span className='flex-1 truncate'>{country.name}</span>
                      <span className='text-xs text-muted-foreground'>
                        {country.code}
                      </span>
                      {isSelected && (
                        <Check
                          aria-hidden='true'
                          className='h-4 w-4 shrink-0 text-primary-text'
                        />
                      )}
                    </button>
                  </li>
                );
              })
            }
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
