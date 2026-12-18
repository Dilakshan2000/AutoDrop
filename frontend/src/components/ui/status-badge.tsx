import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const STATUS_STYLES: Record<
  string,
  { variant: BadgeVariant; dot: string; animate?: boolean }
> = {
  PENDING: { variant: "warning", dot: "bg-warning", animate: true },
  RUNNING: { variant: "info", dot: "bg-info", animate: true },
  COMPLETED: { variant: "success", dot: "bg-success" },
  FAILED: { variant: "danger", dot: "bg-danger" },
  CANCELLED: { variant: "secondary", dot: "bg-muted-foreground" },
  INFO: { variant: "info", dot: "bg-info" },
  SUCCESS: { variant: "success", dot: "bg-success" },
  WARN: { variant: "warning", dot: "bg-warning" },
  WARNING: { variant: "warning", dot: "bg-warning" },
  ERROR: { variant: "danger", dot: "bg-danger" },
  DEBUG: { variant: "secondary", dot: "bg-muted-foreground" },
};

interface StatusBadgeProps {
  status: string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const key = (status ?? "").toUpperCase();
  const style = STATUS_STYLES[key] ?? {
    variant: "secondary" as BadgeVariant,
    dot: "bg-muted-foreground",
  };

  return (
    <Badge variant={style.variant} className={className}>
      <span className='relative flex h-1.5 w-1.5' aria-hidden='true'>
        {style.animate && (
          <span
            className={cn(
              "absolute inline-flex h-full w-full animate-ping rounded-full opacity-70",
              style.dot
            )}
          />
        )}
        <span
          className={cn(
            "relative inline-flex h-1.5 w-1.5 rounded-full",
            style.dot
          )}
        />
      </span>
      {status}
    </Badge>
  );
}
