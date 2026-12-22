import Link from "next/link";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/home", label: "Practise" },
  { href: "/ask", label: "Ask" },
  { href: "/recordings", label: "Recordings" },
] as const;

/** Home's three places, with Ask in the middle: bigger and the only black one, so it stands out. The other two screens lead back with their "Today" link (PageHeader). */
export function MainNav({ current }: { current: (typeof ITEMS)[number]["href"] }) {
  return (
    <nav aria-label="Main" className="flex items-center gap-2">
      {ITEMS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={cn(
            "flex items-center justify-center rounded-full px-2",
            href === "/ask"
              ? "h-16 flex-[1.4] bg-text text-[19px] font-bold text-bg hover:bg-muted"
              : "h-11 flex-1 border bg-surface text-[15px] font-medium text-text hover:bg-surface-2",
            href !== "/ask" && (href === current ? "border-text" : "border-line"),
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
