import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Dots } from "@/components/waiting";

// shadcn/ui Button, restyled to Last Row's tokens. Amber is not a variant on purpose:
// it belongs to the record button and "Your one fix" only (see RecordButton).
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[background-color,color,opacity] duration-150 select-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        // Light pill on the dark room: the main action when it isn't recording.
        primary: "rounded-full bg-text text-bg hover:bg-muted active:bg-subtle",
        // On the lit feedback screen.
        lit: "rounded-full bg-lit-text text-surface hover:bg-lit-muted active:bg-lit-muted",
        outline: "rounded-full border border-line bg-transparent text-text hover:bg-surface active:bg-surface-2",
        ghost: "rounded-full bg-transparent font-medium text-muted hover:bg-surface hover:text-text active:bg-surface-2",
      },
      size: {
        lg: "h-14 w-full px-6 text-base",
        md: "h-12 px-5 text-[15px]",
        sm: "h-11 px-4 text-[15px]",
      },
    },
    defaultVariants: { variant: "primary", size: "lg" },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  children,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean; loading?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  // Busy: the house waiting dots before the label, not tappable, focus kept (aria-disabled, not disabled).
  if (loading && !asChild)
    return (
      <Comp
        data-slot="button"
        aria-disabled
        aria-busy
        className={cn(buttonVariants({ variant, size, className }), "aria-disabled:opacity-80")}
        {...props}
        onClick={(e: React.MouseEvent<HTMLButtonElement>) => e.preventDefault()}
        disabled={false}
      >
        <Dots size="md" />
        {children}
      </Comp>
    );
  return (
    <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props}>
      {children}
    </Comp>
  );
}

export { Button, buttonVariants };
