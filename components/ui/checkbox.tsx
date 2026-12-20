"use client";

import * as React from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

// shadcn/ui Checkbox, restyled. The 22px box sits in a 44px hit area (the wrapping label).
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer size-[22px] shrink-0 rounded-[6px] border border-control bg-surface text-bg transition-colors outline-none",
        "data-[state=checked]:border-text data-[state=checked]:bg-text",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text",
        "aria-invalid:border-text disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
