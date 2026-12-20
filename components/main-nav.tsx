import Link from "next/link";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/home", label: "Practise" },
  { href: "/recordings", label: "Recordings" },
  { href: "/ask", label: "Ask" },
] as const;

/** Home's three places. The other two screens lead back with their "Today" link (PageHeader). */
export function MainNav({ current }: { current: (typeof ITEMS)[number]["href"] }) {
  return (
    <nav aria-label="Main" className="flex gap-2">
      {ITEMS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={cn(
            "flex h-11 flex-1 items-center justify-center rounded-full px-2 text-[15px] font-medium text-text",
            href === current ? "bg-surface-2" : "border border-line hover:bg-surface active:bg-surface-2",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
