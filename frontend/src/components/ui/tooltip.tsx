"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const TooltipProvider = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => {
    return (
      <div ref={ref} className={cn("", className)} {...props}>
        {children}
      </div>
    );
  }
);
TooltipProvider.displayName = "TooltipProvider";

export { TooltipProvider };
