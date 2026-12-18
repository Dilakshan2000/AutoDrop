import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?:
    | "default"
    | "secondary"
    | "destructive"
    | "danger"
    | "outline"
    | "success"
    | "warning"
    | "info";
}

const badgeVariants = {
  default: "border-transparent bg-ali-soft text-ali-text",
  secondary: "border-transparent bg-secondary text-secondary-foreground",
  destructive: "border-transparent bg-danger-soft text-danger-text",
  danger: "border-transparent bg-danger-soft text-danger-text",
  outline: "border-border-strong text-foreground",
  success: "border-transparent bg-success-soft text-success-text",
  warning: "border-transparent bg-warning-soft text-warning-text",
  info: "border-transparent bg-info-soft text-info-text",
} as const;

const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant = "default", ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 transition-colors",
          badgeVariants[variant],
          className
        )}
        {...props}
      />
    );
  }
);
Badge.displayName = "Badge";

export { Badge };
