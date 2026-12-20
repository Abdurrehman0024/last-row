"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Notice } from "@/components/notice";
import { JOB_MAX, PRACTICE_DAY_COUNT, WEEK } from "@/lib/welcome";
import { saveWelcome, type WelcomeState } from "./actions";

const err = "text-[15px] leading-snug font-semibold text-text";

/** One small side-to-side shake on the field that needs attention. Skipped with reduced motion; no layout change. */
function shake(el: Element | null | undefined) {
  if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-6px)" },
      { transform: "translateX(6px)" },
      { transform: "translateX(-4px)" },
      { transform: "translateX(4px)" },
      { transform: "translateX(0)" },
    ],
    { duration: 380, easing: "ease-out" },
  );
}

export function WelcomeForm({ job, days: initialDays }: { job: string; days: number[] }) {
  const [state, action, pending] = useActionState<WelcomeState, FormData>(saveWelcome, {});
  const [days, setDays] = useState<string[]>(initialDays.slice(0, PRACTICE_DAY_COUNT).map(String));
  const [consent, setConsent] = useState(false);
  const timeZoneRef = useRef<HTMLInputElement>(null);
  const [full, setFull] = useState(false);
  const jobRef = useRef<HTMLInputElement>(null);
  const daysRef = useRef<HTMLDivElement>(null);
  const consentRef = useRef<HTMLButtonElement>(null);

  // The time zone is saved automatically from this browser.
  useEffect(() => {
    try {
      if (timeZoneRef.current) timeZoneRef.current.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      // Older browsers: the server uses the default zone.
    }
  }, []);

  // After a refused submit, put focus on the first field that needs attention.
  useEffect(() => {
    const e = state.errors;
    if (!e) return;
    if (e.job) {
      jobRef.current?.focus();
      shake(jobRef.current);
    } else if (e.days) {
      daysRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      shake(daysRef.current);
    } else if (e.consent) {
      consentRef.current?.focus();
      shake(consentRef.current?.parentElement?.parentElement);
    }
  }, [state]);

  function onDays(next: string[]) {
    // Exactly three: a fourth tap is ignored until one is unpicked.
    if (next.length > PRACTICE_DAY_COUNT) return setFull(true);
    setFull(false);
    setDays(next);
  }

  const e = state.errors ?? {};
  const count = `${days.length} of ${PRACTICE_DAY_COUNT} chosen.`;
  return (
    <form action={action} className="flex flex-1 flex-col gap-[22px]">
      <div className="flex flex-col gap-2">
        <Label htmlFor="job">What do you do?</Label>
        <Input
          ref={jobRef}
          id="job"
          name="job"
          defaultValue={state.job ?? job}
          maxLength={JOB_MAX}
          autoComplete="organization-title"
          placeholder="For example: nurse, developer, student"
          aria-invalid={Boolean(e.job) || undefined}
          aria-describedby={e.job ? "job-error" : undefined}
        />
        {e.job && (
          <p id="job-error" className={err}>
            {e.job}
          </p>
        )}
      </div>

      <fieldset className="flex flex-col gap-2.5">
        <legend id="days-legend" className="mb-2.5 text-[15px] font-medium">
          Pick three practice days
        </legend>
        <ToggleGroup
          ref={daysRef}
          type="multiple"
          value={days}
          onValueChange={onDays}
          aria-labelledby="days-legend"
          aria-describedby="days-hint"
          className="grid grid-cols-7 gap-1.5"
        >
          {WEEK.map((d) => (
            <ToggleGroupItem key={d.value} value={String(d.value)} aria-label={d.name}>
              {d.short}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {days.map((d) => (
          <input key={d} type="hidden" name="days" value={d} />
        ))}
        <p id="days-hint" aria-live="polite" className={e.days ? err : "text-[13px] leading-snug text-subtle"}>
          {e.days && days.length !== PRACTICE_DAY_COUNT
            ? `${e.days} ${count}`
            : full
              ? `${count} Tap a chosen day to swap it.`
              : `${count} We'll email you if a practice day passes without a recording.`}
        </p>
      </fieldset>

      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-3">
          {/* The 22px box gets a 44px tap area from the padding around it. */}
          <span className="-m-[11px] flex p-[11px]">
            <Checkbox
              ref={consentRef}
              id="consent"
              name="consent"
              checked={consent}
              onCheckedChange={(v) => setConsent(v === true)}
              aria-invalid={Boolean(e.consent && !consent) || undefined}
              aria-describedby={e.consent && !consent ? "consent-error" : undefined}
            />
          </span>
          <Label htmlFor="consent" className="text-sm leading-[1.45] font-normal text-muted">
            Store my recordings so I can compare my first and latest. Only my voice is uploaded, and I can delete everything at any time.
          </Label>
        </div>
        {e.consent && !consent && (
          <p id="consent-error" className={err}>
            {e.consent}
          </p>
        )}
      </div>

      <input ref={timeZoneRef} type="hidden" name="timeZone" defaultValue="" />
      {state.message && <Notice>{state.message}</Notice>}

      <div className="mt-auto pt-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Start practising"}
        </Button>
      </div>
    </form>
  );
}
