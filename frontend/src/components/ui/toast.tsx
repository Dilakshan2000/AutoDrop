import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ToastProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  variant?: "default" | "destructive" | "success";
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const Toast = React.forwardRef<HTMLDivElement, ToastProps>(
  (
    {
      className,
      variant = "default",
      title,
      description,
      action,
      open = true,
      onOpenChange,
      children,
      ...props
    },
    ref
  ) => {
    if (!open) return null;
    return (
      <div
        ref={ref}
        data-state={open ? "open" : "closed"}
        role='status'
        className={cn(
          "group pointer-events-auto relative flex w-full items-start justify-between space-x-4 overflow-hidden rounded-xl border border-border bg-card p-4 pr-10 text-card-foreground shadow-pop transition-all animate-in fade-in-0 slide-in-from-bottom-3",
          {
            "border-l-4 border-l-success": variant === "success",
            "border-l-4 border-l-danger": variant === "destructive",
            "border-l-4 border-l-primary": variant === "default",
          },
          className
        )}
        {...props}>
        <div className='grid gap-1'>
          {title && (
            <div className='text-sm font-semibold text-card-foreground'>
              {title}
            </div>
          )}
          {description && (
            <div className='text-sm text-muted-foreground'>{description}</div>
          )}
          {children}
        </div>
        {action}
        <button
          type='button'
          aria-label='Dismiss notification'
          className='absolute right-2 top-2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          onClick={() => onOpenChange?.(false)}>
          <X className='h-4 w-4' />
        </button>
      </div>
    );
  }
);
Toast.displayName = "Toast";

export { Toast };
