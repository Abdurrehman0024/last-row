import * as React from "react";
import { cn } from "@/lib/utils";

const TONES = {
  // The room.
  default: "bg-bg text-text",
  // Recording: the house lights go down.
  dim: "bg-bg-dim text-text",
  // Feedback: the lights come back up.
  lit: "bg-lit text-lit-text",
} as const;

export type Tone = keyof typeof TONES;

/** One screen: full-bleed background, a phone-width column centred on larger screens. */
export function Screen({
  tone = "default",
  className,
  frameClassName,
  children,
  ...props
}: React.ComponentProps<"main"> & { tone?: Tone; frameClassName?: string }) {
  return (
    <div className={cn("relative min-h-dvh w-full overflow-x-clip transition-colors duration-700 ease-house", TONES[tone], frameClassName)}>
      <main className={cn("screen-column relative gap-6", className)} {...props}>
        {children}
      </main>
    </div>
  );
}

/** The quiet "LAST ROW" mark at the top of a screen. */
export function Brand({ className }: { className?: string }) {
  return <p className={cn("eyebrow text-subtle", className)}>Last Row</p>;
}
