import * as React from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/** A short message that needs attention. The icon and the words carry it, not colour alone. */
export function Notice({ children, className, live = true }: { children: React.ReactNode; className?: string; live?: boolean }) {
  return (
    <div role={live ? "alert" : undefined} className={cn("flex gap-3 rounded-card border border-line bg-surface p-4 text-[15px] leading-relaxed", className)}>
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-text" aria-hidden="true" strokeWidth={1.75} />
      <div className="min-w-0 whitespace-pre-line">{children}</div>
    </div>
  );
}
