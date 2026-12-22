import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

// The one yellow control. A circle with a black dot (record) or a black square (stop).
// The ring takes the text colour: yellow alone is too faint against cream.
const SIZES = {
  lg: { ring: "size-[132px]", record: "size-11", stop: "size-10 rounded-[8px]" },
  md: { ring: "size-24", record: "size-[34px]", stop: "size-[30px] rounded-[6px]" },
} as const;

type Common = { size?: keyof typeof SIZES; kind?: "record" | "stop"; label: string; caption?: React.ReactNode; className?: string };

function Face({ size = "lg", kind = "record" }: Pick<Common, "size" | "kind">) {
  const s = SIZES[size];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center rounded-full border-[3px] border-text bg-yellow transition-[filter,opacity] duration-150 group-hover:brightness-105 group-active:brightness-90",
        "group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-text",
        s.ring,
      )}
    >
      {/* Dot to square in place (Home's one-tap recorder), so the button morphs instead of being replaced. */}
      <span
        className={cn(
          "bg-on-yellow transition-[width,height,border-radius] duration-300 ease-house",
          kind === "record" ? cn("rounded-full", s.record) : s.stop,
        )}
      />
    </span>
  );
}

const wrap = "group flex flex-col items-center gap-3.5 rounded-[28px] outline-none text-[15px] font-medium";

/** Record or stop as a button. The visible caption is the accessible name. */
export function RecordButton({
  size,
  kind,
  label,
  caption,
  className,
  ...props
}: Common & Omit<React.ComponentProps<"button">, "children">) {
  return (
    <button type="button" aria-label={label} className={cn(wrap, "disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-60", className)} {...props}>
      <Face size={size} kind={kind} />
      {caption}
    </button>
  );
}

/** Record as a link (the retake screen goes back to Home, where one tap starts recording). */
export function RecordLink({ href, size, label, caption, className }: Common & { href: string }) {
  return (
    <Link href={href} aria-label={label} className={cn(wrap, className)}>
      <Face size={size} />
      {caption}
    </Link>
  );
}
