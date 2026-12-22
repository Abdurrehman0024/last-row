"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, ChevronLeft } from "lucide-react";
import { CHAT_DAILY_LIMIT, CHAT_LIMIT_MESSAGE, MAX_QUESTION, MODES, MODE_LABELS } from "@/lib/chat/rules";
import type { Mode } from "@/lib/assistant/chat";
import { noDashes } from "@/lib/ui/plain-text";
import { cn } from "@/lib/utils";
import { Screen } from "@/components/screen";
import { Notice } from "@/components/notice";
import { Dots } from "@/components/waiting";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OFFLINE } from "@/lib/failures";
import { isOffline, sendClientReport } from "@/lib/client-report";
import { Label } from "@/components/ui/label";

type Message = {
  id: string;
  question: string;
  answer: string;
  helpful: boolean | null;
  // Only known for answers given on this visit (the database keeps the words, not the cards).
  sources?: string[];
  safety?: "none" | "distress" | "danger";
};

const EMAIL = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/;

/** The coach's words without long dashes, in paragraphs, with any email address as a tappable mailto: link. */
function Answer({ text }: { text: string }) {
  return (
    <>
      {noDashes(text)
        .split(/\n{2,}/)
        .map((para, i) => (
          <p key={i}>
            {para.split(EMAIL).map((part, j) =>
              j % 2 === 1 ? (
                <a key={j} href={`mailto:${part}`} className="-my-3 inline-block py-3 font-medium break-all underline underline-offset-4">
                  {part}
                </a>
              ) : (
                <span key={j}>{part}</span>
              ),
            )}
          </p>
        ))}
    </>
  );
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Chat({ initial, initialLeft }: { initial: Message[]; initialLeft: number }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>(initial);
  const [left, setLeft] = useState(initialLeft);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null); // the question being answered
  const [error, setError] = useState<string | null>(null);
  // The question that failed for a reason that usually passes (busy, slow, no connection): "Ask again" resends it.
  const [retry, setRetry] = useState<{ q: string; mode: Mode | null } | null>(null);
  const [announce, setAnnounce] = useState("");
  const scroller = useRef<HTMLElement>(null);
  const nearBottom = useRef(true);
  const lastGroup = useRef<HTMLDivElement>(null);
  const followNext = useRef<"bottom" | "answer" | null>(null);

  const done = left <= 0;

  // Opening the screen: start at the latest message.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  // After a send, follow to the bottom. When an answer arrives, show it from the question down,
  // but only if the student was already at the bottom: if they scrolled up to read, stay put.
  useEffect(() => {
    const el = scroller.current;
    const how = followNext.current;
    followNext.current = null;
    if (!el || !how) return;
    const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
    const bottom = el.scrollHeight - el.clientHeight;
    const top = how === "answer" && lastGroup.current ? Math.min(lastGroup.current.offsetTop - el.offsetTop - 8, bottom) : bottom;
    el.scrollTo({ top, behavior });
  }, [messages, pending]);

  const onScroll = () => {
    const el = scroller.current;
    if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const send = useCallback(
    async (question: string, mode: Mode | null) => {
      const q = question.trim();
      // At the daily limit typed words still go: the server always answers a student in distress.
      if (pending || (done && mode) || (!q && !mode)) return;
      setError(null);
      setRetry(null);
      setDraft("");
      followNext.current = "bottom";
      setPending(q || MODE_LABELS[mode!]);
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: q, mode }),
        });
        // A lost session is redirected to the login page (HTML), so don't trust res.json() blindly.
        const data = (await res.json().catch(() => ({ error: "not_logged_in" }))) as Record<string, unknown>;
        const status = res.redirected ? 401 : res.status;
        if (status === 200) {
          const text = String(data.text ?? "");
          if (nearBottom.current) followNext.current = "answer";
          setMessages((m) => [
            ...m,
            {
              id: String(data.id),
              question: String(data.question ?? q),
              answer: text,
              helpful: null,
              sources: (data.sources as string[] | undefined) ?? [],
              safety: (data.safety as Message["safety"]) ?? "none",
            },
          ]);
          setLeft(Number(data.left ?? 0));
          const remaining = Number(data.left ?? 0);
          setAnnounce(`Coach: ${noDashes(text)}${remaining === 0 ? ` ${CHAT_LIMIT_MESSAGE}` : ""}`);
          return;
        }
        setDraft(q);
        if (status === 429) {
          setLeft(0);
          if (done) setError(CHAT_LIMIT_MESSAGE);
          setAnnounce(CHAT_LIMIT_MESSAGE);
        }
        else if (status === 403 && data.error === "no_consent") router.push("/welcome");
        else if (status === 401 || data.error === "not_logged_in") setError("Please log in again to keep asking.");
        else {
          setError(typeof data.message === "string" ? data.message : "Something went wrong on our side. Please try again.");
          if (data.retryable === true || status >= 500) setRetry({ q, mode });
        }
      } catch {
        const offline = isOffline();
        sendClientReport({ kind: "chat_unreachable", offline });
        setDraft(q);
        setError(offline ? OFFLINE.chat : "We couldn't reach Last Row. Check your connection and ask again.");
        setRetry({ q, mode });
      } finally {
        setPending(null);
      }
    },
    [pending, done, router],
  );

  const toggleHelpful = async (id: string, current: boolean | null) => {
    const next = current !== true;
    setMessages((m) => m.map((x) => (x.id === id ? { ...x, helpful: next } : x)));
    try {
      const res = await fetch(`/api/chat/${id}/helpful`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ helpful: next }),
      });
      if (!res.ok || res.redirected) throw new Error();
    } catch {
      setMessages((m) => m.map((x) => (x.id === id ? { ...x, helpful: current } : x)));
      setRetry(null);
      setError("We couldn't save that. Please try again.");
    }
  };

  const busy = pending !== null;
  // The four buttons are only a way to begin: gone once the student types or the chat has a message.
  // After that the same words, typed, do the same job (typedMode in lib/assistant/quiz.ts).
  const showStarters = messages.length === 0 && !busy && draft === "";

  return (
    <Screen className="h-dvh gap-4">
      <header className="flex items-center gap-2">
        <Link
          href="/home"
          className="-ml-2 flex min-h-11 w-[76px] shrink-0 items-center gap-1 rounded-full px-2 text-[15px] text-text hover:text-muted"
        >
          <ChevronLeft className="size-[18px]" aria-hidden="true" strokeWidth={1.8} />
          Today
        </Link>
        <h1 className="flex-1 text-center text-[18px] leading-tight font-semibold">Ask about the lecture</h1>
        <span className="w-[68px] shrink-0" aria-hidden="true" />
      </header>

      <section
        ref={scroller}
        onScroll={onScroll}
        aria-label="Conversation"
        aria-busy={busy}
        className="chat-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain py-1"
      >
        {showStarters ? (
          <div className="my-auto flex flex-col gap-2">
            <p className="mb-2 text-center text-[15px] leading-relaxed text-muted">
              Ask anything from Waqas&apos;s lecture, or start here.
            </p>
            {MODES.map((mode) => (
              <Button
                key={mode}
                type="button"
                variant="outline"
                size="sm"
                disabled={done}
                onClick={() => send("", mode)}
                className="h-12 w-full bg-surface font-medium"
              >
                {MODE_LABELS[mode]}
              </Button>
            ))}
          </div>
        ) : null}

        {messages.map((m, i) => (
          <div key={m.id} ref={i === messages.length - 1 ? lastGroup : undefined} className="flex flex-col gap-3">
            <p className="max-w-[80%] self-end rounded-[16px_16px_4px_16px] bg-surface-2 px-3.5 py-3 text-[15px] leading-[1.45] break-words">
              {m.question}
            </p>
            <div className="flex max-w-[88%] flex-col gap-1.5 self-start">
              <div
                className={cn(
                  "flex flex-col gap-3 rounded-[16px_16px_16px_4px] border bg-surface px-4 py-3.5 text-[15px] leading-normal break-words",
                  m.safety && m.safety !== "none" ? "border-control" : "border-line",
                )}
              >
                <Answer text={m.answer} />
              </div>
              <div className="flex items-center gap-2">
                {m.sources?.length ? (
                  <p className="min-w-0 text-[13px] leading-snug text-subtle">
                    From the lecture: {m.sources.join(", ")}
                  </p>
                ) : null}
                <button
                  type="button"
                  aria-pressed={m.helpful === true}
                  onClick={() => toggleHelpful(m.id, m.helpful)}
                  className={cn(
                    "ml-auto inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
                    m.helpful === true
                      ? "border-control bg-surface-2 text-text"
                      : "border-line bg-transparent text-muted hover:bg-surface-2 hover:text-text",
                  )}
                >
                  {m.helpful === true ? <Check className="size-4" aria-hidden="true" strokeWidth={2} /> : null}
                  Helpful
                </button>
              </div>
            </div>
          </div>
        ))}

        {busy ? (
          <div className="flex flex-col gap-3">
            <p className="max-w-[80%] self-end rounded-[16px_16px_4px_16px] bg-surface-2 px-3.5 py-3 text-[15px] leading-[1.45] break-words">
              {pending}
            </p>
            <p className="flex items-center gap-2 self-start rounded-[16px_16px_16px_4px] border border-line bg-surface px-4 py-3.5 text-[15px] text-muted">
              <Dots size="sm" />
              Thinking
            </p>
          </div>
        ) : null}
      </section>

      <p className="sr-only" aria-live="polite">
        {busy ? "Thinking" : announce}
      </p>

      {error ? (
        <div className="flex flex-col gap-2">
          <Notice>{error}</Notice>
          {retry && !busy && (
            <Button type="button" variant="outline" size="sm" onClick={() => send(retry.q, retry.mode)}>
              Ask again
            </Button>
          )}
        </div>
      ) : null}

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft, null);
        }}
      >
        <Label htmlFor="question" className="sr-only">
          Your question
        </Label>
        <Input
          id="question"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_QUESTION}
          placeholder={done ? "Back tomorrow" : "Ask anything from the lecture"}
          autoComplete="off"
          enterKeyHint="send"
          className="h-12 rounded-full px-4"
        />
        <Button
          type="submit"
          size="md"
          aria-label="Send question"
          aria-disabled={busy || !draft.trim() || undefined}
          className="size-12 shrink-0 p-0"
        >
          <ArrowUp aria-hidden="true" strokeWidth={2} />
        </Button>
      </form>

      <p className="text-center text-[13px] leading-snug text-subtle">
        {done ? CHAT_LIMIT_MESSAGE : `${left} of ${CHAT_DAILY_LIMIT} questions left today`}
      </p>
    </Screen>
  );
}
