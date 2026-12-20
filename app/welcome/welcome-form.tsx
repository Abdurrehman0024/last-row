"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Notice } from "@/components/notice";
import { cn } from "@/lib/utils";
import { JOB_MAX, PRACTICE_DAY_COUNT, WEEK, parseWelcome, type WelcomeErrors } from "@/lib/welcome";
import { saveWelcome, type WelcomeState } from "./actions";

type Field = keyof WelcomeErrors;
const ORDER: Field[] = ["job", "days", "consent"];
const SHORT: Record<Field, string> = {
  job: "What you do",
  days: "Your three practice days",
  consent: "Your OK to store recordings",
};

/** The message under a field: icon plus words, in the danger colour, tied to the field for screen readers. */
function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-2 text-sm leading-snug font-medium text-danger">
      <CircleAlert className="mt-px size-4 shrink-0" aria-hidden="true" strokeWidth={2} />
      <span>{children}</span>
    </p>
  );
}

export function WelcomeForm({ job, days: initialDays }: { job: string; days: number[] }) {
  const [state, action, pending] = useActionState<WelcomeState, FormData>(saveWelcome, {});
  const [jobValue, setJobValue] = useState(state.job ?? job);
  const [days, setDays] = useState<string[]>(initialDays.slice(0, PRACTICE_DAY_COUNT).map(String));
  const [consent, setConsent] = useState(false);
  const [full, setFull] = useState(false);
  // Errors only show after the first try to continue; then they update live as each one is fixed.
  const [tried, setTried] = useState(false);
  const [nudge, setNudge] = useState<{ field: Field; n: number } | null>(null);
  const timeZoneRef = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const jobBox = useRef<HTMLDivElement>(null);
  const daysBox = useRef<HTMLDivElement>(null);
  const consentBox = useRef<HTMLDivElement>(null);

  // The time zone is saved automatically from this browser.
  useEffect(() => {
    try {
      if (timeZoneRef.current) timeZoneRef.current.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      // Older browsers: the server uses the default zone.
    }
  }, []);

  const live = parseWelcome({ job: jobValue, days, timeZone: "", consent: consent ? "on" : "" });
  const clientErrors: WelcomeErrors = live.ok ? {} : live.errors;
  // Server errors (if the browser check was skipped) show until the student changes something.
  const e: WelcomeErrors = tried ? clientErrors : (state.errors ?? {});
  const missing = ORDER.filter((f) => e[f]);

  /** Scroll the field into the middle of the screen and put the cursor in it. */
  function scrollTo(field: Field) {
    const box = (field === "job" ? jobBox : field === "days" ? daysBox : consentBox).current;
    if (!box) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
    box.querySelector<HTMLElement>("input:not([type=hidden]), button")?.focus({ preventScroll: true });
  }

  /** Point at a field: scroll to it, focus it and give it one short nudge. */
  function point(field: Field) {
    scrollTo(field);
    setNudge((prev) => ({ field, n: (prev?.n ?? 0) + 1 }));
  }

  // After the server refuses a submit, scroll to the first field it named.
  useEffect(() => {
    const first = ORDER.find((f) => state.errors?.[f]);
    if (first) scrollTo(first);
  }, [state]);

  function onSubmit(ev: FormEvent<HTMLFormElement>) {
    setTried(true);
    const first = ORDER.find((f) => clientErrors[f]);
    if (first) {
      ev.preventDefault();
      point(first);
    }
  }

  function onDays(next: string[]) {
    // Exactly three: a fourth tap is ignored until one is unpicked.
    if (next.length > PRACTICE_DAY_COUNT) return setFull(true);
    setFull(false);
    setDays(next);
  }

  const shake = (f: Field) => (nudge?.field === f ? "nudge" : "");
  const count = `${days.length} of ${PRACTICE_DAY_COUNT} chosen`;

  return (
    <form action={action} onSubmit={onSubmit} noValidate className="flex flex-1 flex-col gap-[22px]">
      {missing.length > 0 && (
        <div
          ref={summaryRef}
          role="alert"
          className="flex flex-col gap-2 rounded-card border-2 border-danger bg-danger-soft p-4"
        >
          <p className="flex items-center gap-2 text-[15px] font-semibold text-danger">
            <CircleAlert className="size-5 shrink-0" aria-hidden="true" strokeWidth={2} />
            {missing.length === 1 ? "One thing left before you start" : `${missing.length} things left before you start`}
          </p>
          <ul className="flex flex-col gap-1 pl-7">
            {missing.map((f) => (
              <li key={f}>
                <button
                  type="button"
                  onClick={() => point(f)}
                  className="min-h-11 text-left text-[15px] text-text underline decoration-danger decoration-2 underline-offset-4"
                >
                  {SHORT[f]}
                  {f === "days" ? ` (${count})` : ""}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div
        ref={jobBox}
        key={`job-${shake("job") && nudge?.n}`}
        className={cn("flex flex-col gap-2", shake("job"))}
      >
        <Label htmlFor="job" className={cn(e.job && "text-danger")}>
          What do you do?
        </Label>
        <Input
          id="job"
          name="job"
          value={jobValue}
          onChange={(ev) => setJobValue(ev.target.value)}
          maxLength={JOB_MAX}
          autoComplete="organization-title"
          placeholder="For example: nurse, developer, student"
          aria-invalid={Boolean(e.job) || undefined}
          aria-describedby={e.job ? "job-error" : undefined}
          className={cn(e.job && "border-2 border-danger bg-danger-soft focus-visible:border-danger")}
        />
        {e.job && <FieldError id="job-error">{e.job}</FieldError>}
      </div>

      <div
        ref={daysBox}
        key={`days-${shake("days") && nudge?.n}`}
        className={cn(
          "-mx-3 rounded-card px-3 py-3",
          e.days && "border-2 border-danger bg-danger-soft",
          shake("days"),
        )}
      >
        <fieldset className="flex flex-col gap-2.5">
          <legend id="days-legend" className={cn("mb-2.5 text-[15px] font-medium", e.days && "text-danger")}>
            Pick three practice days
          </legend>
          <ToggleGroup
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
          {e.days ? (
            <FieldError id="days-hint">
              {days.length === 0
                ? `Tap ${PRACTICE_DAY_COUNT} days you can practise on. ${count}.`
                : `Tap ${PRACTICE_DAY_COUNT - days.length} more. ${count}.`}
            </FieldError>
          ) : (
            <p id="days-hint" aria-live="polite" className="text-[13px] leading-snug text-subtle">
              {full
                ? `${count}. Tap a chosen day to swap it.`
                : `${count}. We'll email you if a practice day passes without a recording.`}
            </p>
          )}
        </fieldset>
      </div>

      <div
        ref={consentBox}
        key={`consent-${shake("consent") && nudge?.n}`}
        className={cn(
          "-mx-3 flex flex-col gap-2 rounded-card px-3 py-3",
          e.consent && "border-2 border-danger bg-danger-soft",
          shake("consent"),
        )}
      >
        <div className="flex items-start gap-3">
          {/* The 22px box gets a 44px tap area from the padding around it. */}
          <span className="-m-[11px] flex p-[11px]">
            <Checkbox
              id="consent"
              name="consent"
              checked={consent}
              onCheckedChange={(v) => setConsent(v === true)}
              aria-invalid={Boolean(e.consent) || undefined}
              aria-describedby={e.consent ? "consent-error" : undefined}
              className={cn(e.consent && "border-2 border-danger")}
            />
          </span>
          <Label htmlFor="consent" className={cn("text-sm leading-[1.45] font-normal", e.consent ? "text-text" : "text-muted")}>
            Store my recordings so I can compare my first and latest. Only my voice is uploaded, and I can delete everything at any time.
          </Label>
        </div>
        {e.consent && <FieldError id="consent-error">{e.consent}</FieldError>}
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
