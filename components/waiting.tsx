import * as React from "react";
import { cn } from "@/lib/utils";
import { Screen, type Tone } from "@/components/screen";

/*
  The one way Last Row waits. Three softly pulsing dots, everywhere:
  - <Dots>        inline (busy buttons, "Thinking" in Ask)
  - <Waiting>     the centred block: dots, a heading, a line, a reassurance
  - <WaitScreen>  <Waiting> as a whole screen (page loading, feedback being prepared)
  The dots take the text colour (bg-current). Reduced motion: they stay still and fully visible.
*/

/** The words on each wait screen, in one place so the handoffs between them read as one flow. */
export const WAIT = {
  today: { status: "Loading today", title: "Getting today ready", body: "Your topic and your one fix." },
  saving: { status: "Saving your recording", title: "Saving your recording", body: "Keep this page open. It only takes a moment." },
  opening: { status: "Opening your recording", title: "Opening your recording", note: "Your recording is saved." },
  listening: {
    status: "Listening to your recording.",
    title: "Listening to your recording",
    body: "Your feedback is on its way. It usually takes under a minute.",
    note: "Your recording is saved.",
  },
  questions: { status: "Loading your questions", title: "Opening your questions", body: "Ask anything about the lecture." },
} as const;

const DOT ={ lg: "size-3", md: "size-2", sm: "size-1.5" } as const;
const GAP = { lg: "gap-2.5", md: "gap-1.5", sm: "gap-1" } as const;

export function Dots({ size = "lg", className }: { size?: keyof typeof DOT; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center", GAP[size], className)}>
      <span className={cn("listening-dot rounded-full bg-current", DOT[size])} />
      <span className={cn("listening-dot rounded-full bg-current", DOT[size])} />
      <span className={cn("listening-dot rounded-full bg-current", DOT[size])} />
    </span>
  );
}

type WaitingProps = {
  title: React.ReactNode;
  body?: React.ReactNode;
  note?: React.ReactNode; // small reassurance under the body ("Your recording is saved.")
  children?: React.ReactNode; // anything after (a notice, a retry button)
  headingRef?: React.Ref<HTMLHeadingElement>;
  as?: "h1" | "h2";
  className?: string;
};

export function Waiting({ title, body, note, children, headingRef, as: H = "h1", className }: WaitingProps) {
  return (
    <div className={cn("wait-in flex flex-1 flex-col items-center justify-center gap-[22px] px-2 text-center", className)}>
      <Dots className="text-text" />
      <H ref={headingRef} tabIndex={-1} className="text-[30px] leading-[1.2] font-semibold outline-none">
        {title}
      </H>
      {body && <div className="max-w-[280px] text-base leading-normal text-muted">{body}</div>}
      {note && <p className="mt-3 text-sm text-subtle">{note}</p>}
      {children}
    </div>
  );
}

/** A whole screen of waiting. `status` is what a screen reader hears (defaults to nothing extra). */
export function WaitScreen({ tone, status, ...props }: WaitingProps & { tone?: Tone; status?: string }) {
  return (
    <Screen tone={tone} className="px-8">
      {status && (
        <p className="sr-only" role="status">
          {status}
        </p>
      )}
      <Waiting {...props} />
    </Screen>
  );
}
