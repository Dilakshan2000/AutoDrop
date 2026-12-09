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
        role="status"
        className={cn(
          "group pointer-events-auto relative flex w-full items-start justify-between space-x-4 overflow-hidden rounded-md border bg-background p-4 pr-8 text-foreground shadow-lg transition-all animate-in fade-in-0 slide-in-from-bottom-4",
          {
            "border-l-4 border-ds-green": variant === "success",
            "border-l-4 border-destructive": variant === "destructive",
          },
          className
        )}
        {...props}
      >
        <div className="grid gap-1">
          {title && <div className="text-sm font-semibold">{title}</div>}
          {description && (
            <div className="text-sm text-muted-foreground">{description}</div>
          )}
          {children}
        </div>
        {action}
        <button
          type="button"
          aria-label="Dismiss notification"
          className="absolute right-2 top-2 rounded-md p-1 text-foreground/50 opacity-70 transition-opacity hover:text-foreground hover:opacity-100 focus:outline-none focus:ring-2 group-hover:opacity-100"
          onClick={() => onOpenChange?.(false)}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
);
Toast.displayName = "Toast";

export { Toast };
