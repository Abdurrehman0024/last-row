import * as React from "react";
import { cn } from "@/lib/utils";

// shadcn/ui Input, restyled. 16px text so iOS doesn't zoom on focus; 48px tall for thumbs.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-12 w-full min-w-0 rounded-control border border-control bg-surface px-3.5 text-base text-text transition-colors outline-none",
        "placeholder:text-[14px] placeholder:text-subtle focus-visible:border-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text",
        "aria-invalid:border-text disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
