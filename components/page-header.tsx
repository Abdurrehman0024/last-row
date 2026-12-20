import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** The header of a screen one step away from Home: a "Today" back link and the screen's name. */
export function PageHeader({ title }: { title: string }) {
  return (
    <header className="flex items-center gap-2">
      <Link
        href="/home"
        className="-ml-2 flex min-h-11 w-[76px] shrink-0 items-center gap-1 rounded-full px-2 text-[15px] text-text hover:text-muted"
      >
        <ChevronLeft className="size-[18px]" aria-hidden="true" strokeWidth={1.8} />
        Today
      </Link>
      <h1 className="flex-1 text-center text-[18px] leading-tight font-semibold">{title}</h1>
      <span className="w-[68px] shrink-0" aria-hidden="true" />
    </header>
  );
}
