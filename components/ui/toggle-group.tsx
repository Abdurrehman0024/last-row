"use client";

import * as React from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

// shadcn/ui ToggleGroup, restyled. Radix gives aria-pressed and arrow-key movement.
function ToggleGroup({ className, ...props }: React.ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return <ToggleGroupPrimitive.Root data-slot="toggle-group" className={cn("flex", className)} {...props} />;
}

function ToggleGroupItem({ className, ...props }: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(
        "flex h-11 min-w-0 items-center justify-center rounded-[10px] border border-control bg-surface text-[13px] font-semibold text-subtle transition-colors outline-none",
        "hover:border-control hover:text-text",
        "data-[state=on]:border-text data-[state=on]:bg-text data-[state=on]:text-bg",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text",
        className,
      )}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
