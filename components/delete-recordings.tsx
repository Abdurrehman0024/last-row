"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  /** One recording, or all of the student's recordings when left out. */
  id?: string;
  tone?: "default" | "lit";
  className?: string;
};

const COPY = {
  one: {
    open: "Delete this recording",
    ask: "Delete this recording and its feedback? This can't be undone.",
    yes: "Delete it",
    no: "Keep it",
  },
  all: {
    open: "Delete all my recordings",
    ask: "This deletes every recording, its audio and its feedback. Your one fix starts fresh. This can't be undone.",
    yes: "Delete everything",
    no: "Keep them",
  },
};

/**
 * Deletion with an in-page confirm step (no browser dialog). One recording goes back to the
 * list afterwards; deleting all of them refreshes the list into its empty state.
 */
export function DeleteRecordings({ id, tone = "default", className }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<"closed" | "confirm" | "busy" | "error">("closed");
  const copy = id ? COPY.one : COPY.all;
  const lit = tone === "lit";

  // A confirm left open should not greet the student when they come back to this page.
  useLayoutEffect(() => () => setStep("closed"), []);

  // Focus follows the step: the safe choice when the question opens, the opener when it closes.
  const opener = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const was = useRef(step);
  useEffect(() => {
    if (step === "confirm" && was.current === "closed") keep.current?.focus();
    if (step === "closed" && was.current !== "closed") opener.current?.focus();
    was.current = step;
  }, [step]);

  async function remove() {
    setStep("busy");
    const res = await fetch(id ? `/api/recordings/${id}` : "/api/recordings", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setStep("error");
    setStep("closed");
    if (id) router.replace("/recordings");
    else router.refresh();
  }

  const quiet = lit ? "text-lit-muted hover:bg-lit-surface hover:text-lit-text" : undefined;

  if (step === "closed")
    return (
      <div className={cn("flex justify-center", className)}>
        <Button ref={opener} variant="ghost" size="sm" className={quiet} onClick={() => setStep("confirm")}>
          {copy.open}
        </Button>
      </div>
    );

  return (
    <div
      role="group"
      aria-label={copy.open}
      className={cn("flex flex-col gap-3 rounded-card border p-4", lit ? "border-lit-line" : "border-line", className)}
    >
      <p className="text-[15px] leading-relaxed" role={step === "error" ? "alert" : undefined}>
        {step === "error" ? "We couldn't delete that. Please try again." : copy.ask}
      </p>
      <div className="flex gap-2.5">
        <Button
          variant="outline"
          size="sm"
          className={cn("flex-1", lit && "border-lit-line text-lit-text hover:bg-lit-surface")}
          aria-disabled={step === "busy" || undefined}
          onClick={step === "busy" ? undefined : remove}
        >
          {step === "busy" ? "Deleting" : copy.yes}
        </Button>
        <Button ref={keep} variant="ghost" size="sm" className={cn("flex-1", quiet)} onClick={() => setStep("closed")} disabled={step === "busy"}>
          {copy.no}
        </Button>
      </div>
    </div>
  );
}
