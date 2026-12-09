import * as React from "react";
import { cn } from "@/lib/utils";

export interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(
  ({ className, children, defaultValue, onValueChange, ...props }, ref) => {
    const [value, setValue] = React.useState(defaultValue);
    const handleChange = (v: string) => {
      setValue(v);
      onValueChange?.(v);
    };
    return (
      <div ref={ref} className={cn("flex flex-col", className)} {...props}>
        {React.Children.map(children, (child) =>
          React.isValidElement(child) && (child.type === TabsList || child.type === TabsContent)
            ? React.cloneElement(child, { value, onValueChange: handleChange })
            : child
        )}
      </div>
    );
  }
);
Tabs.displayName = "Tabs";

const TabsList = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { value: string; onValueChange: (v: string) => void }>(
  ({ className, children, value, onValueChange, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground", className)}
      {...props}
    >
      {React.Children.map(children, (child) =>
        React.isValidElement(child) && child.type === TabsTrigger
          ? React.cloneElement(child, { value, onValueChange })
          : child
      )}
    </div>
  )
);
TabsList.displayName = "TabsList";

const TabsTrigger = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { value: string; onValueChange: (v: string) => void }>(
  ({ className, value, onValueChange, children, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm",
        className
      )}
      onClick={() => onValueChange(value)}
      {...props}
    >
      {children}
    </button>
  )
);
TabsTrigger.displayName = "TabsTrigger";

const TabsContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { value: string; onValueChange: (v: string) => void }>(
  ({ className, children, value, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", className)}
      {...props}
    >
      {React.Children.map(children, (child) =>
        React.isValidElement(child) && child.type === TabsPanel
          ? React.cloneElement(child, { value })
          : child
      )}
    </div>
  )
);
TabsContent.displayName = "TabsContent";

const TabsPanel = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { value: string }>(
  ({ className, children, value, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("hidden", className)}
      hidden={true}
      {...props}
    >
      {children}
    </div>
  )
);
TabsPanel.displayName = "TabsPanel";

// This is a simplified version - in production you'd want full Radix Tabs
export { Tabs, TabsList, TabsTrigger, TabsContent, TabsPanel };
