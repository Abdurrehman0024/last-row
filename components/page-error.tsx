"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brand, Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { OFFLINE } from "@/lib/failures";
import { isOffline, sendClientReport } from "@/lib/client-report";
import { shake } from "@/lib/ui/shake";

/**
 * The calm screen for a page that couldn't load (app/error.tsx and app/global-error.tsx).
 * Bold message and a small shake, no red. Try again reloads the page's data; Back to today is
 * the way out. The crash is reported with its digest, which matches the server's log line.
 */
// The browser's online/offline state, kept current by its own events.
const subscribe = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const path = usePathname() ?? "/";
  const heading = useRef<HTMLHeadingElement>(null);
  const offline = useSyncExternalStore(subscribe, isOffline, () => false);
  // "Trying again" lasts until a new error arrives (the retry failed) or the page recovers.
  const [triedFor, setTriedFor] = useState<unknown>(null);
  const trying = triedFor !== null && triedFor === error;

  useEffect(() => {
    const off = isOffline();
    heading.current?.focus();
    shake(heading.current);
    const digest =
      typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;
    sendClientReport({ kind: "page_error", path: path.slice(0, 120), digest: digest?.slice(0, 64), offline: off });
  }, [error, path]);

  return (
    <Screen className="gap-5 px-7">
      <Brand />
      <div className="flex flex-1 flex-col justify-center gap-4">
        <h1 ref={heading} tabIndex={-1} className="text-[30px] leading-[1.2] font-semibold outline-none">
          This page didn&apos;t load.
        </h1>
        <p className="text-[17px] leading-normal text-muted">
          {offline ? OFFLINE.page : "Something went wrong on our side. Your recordings are safe. Try again, or go back to today."}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Button
          loading={trying}
          onClick={() => {
            setTriedFor(error);
            retry();
          }}
        >
          {trying ? "Trying again" : "Try again"}
        </Button>
        {path !== "/home" && (
          <Button variant="ghost" size="sm" asChild>
            <Link href="/home">Back to today</Link>
          </Button>
        )}
      </div>
    </Screen>
  );
}
