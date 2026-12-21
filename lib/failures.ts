// Failures in plain words. Turns any thrown error into: what kind of failure it was, which service
// it came from, one plain sentence saying why (for the owner's log), and the calm message the
// student sees. Pure (no I/O): safe for the browser, the server and tests. lib/log.ts stores events.
//
// Privacy: the owner's sentence is built from content-free facts only (error name, HTTP status,
// error code). A provider's own error message is never copied: it can echo part of an API key
// (OpenAI 401) or the model's output. Only our own errors' messages are used, cleaned.

export type FailureKind =
  | "busy" // the service is overloaded or we hit its rate limit (HTTP 429, 529)
  | "down" // the service is broken or unreachable (HTTP 5xx, connection refused)
  | "timeout" // the service took too long
  | "setup" // something only the owner can fix: a key, credit, a missing setting
  | "bug"; // anything else: a bug on our side, or an answer we couldn't use

export type Service = "speech" | "ai" | "moderation" | "database" | "storage" | "app";

export const SERVICE_NAMES: Record<Service, string> = {
  speech: "ElevenLabs speech to text",
  ai: "the OpenAI language model",
  moderation: "the OpenAI safety check",
  database: "the Supabase database",
  storage: "Supabase audio storage",
  app: "Last Row's own code",
};

const KINDS: readonly FailureKind[] = ["busy", "down", "timeout", "setup", "bug"];
/** Worth trying again soon: the cause is usually gone within a minute. */
export const isRetryable = (kind: FailureKind) => kind === "busy" || kind === "down" || kind === "timeout";

export type Failure = {
  kind: FailureKind;
  service: Service;
  retryable: boolean;
  /** One plain sentence for the owner: what went wrong and where. Never speech, questions or keys. */
  why: string;
  /** Content-free facts for searching the log. */
  tech: { name?: string; status?: number; code?: string };
};

type Errish = {
  name?: unknown;
  status?: unknown;
  statusCode?: unknown;
  code?: unknown;
  message?: unknown;
  cause?: unknown;
  body?: unknown;
};

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function httpStatus(e: Errish): number | undefined {
  for (const v of [e.status, e.statusCode]) {
    if (typeof v === "number" && v >= 100 && v < 600) return v;
    if (typeof v === "string" && /^\d{3}$/.test(v)) return Number(v);
  }
  return undefined;
}

/** The error and its causes (a fetch failure keeps the real reason in `cause`), at most 4 deep. */
function chain(e: unknown): Errish[] {
  const out: Errish[] = [];
  let cur: unknown = e;
  while (cur && typeof cur === "object" && out.length < 4) {
    out.push(cur as Errish);
    cur = (cur as Errish).cause;
  }
  return out;
}

/** A short code a provider puts in a structured field (OpenAI `code`, ElevenLabs `detail.status`). */
function codeOf(e: Errish): string | undefined {
  const own = text(e.code);
  if (own && /^[A-Za-z0-9_.-]{2,60}$/.test(own)) return own;
  const detail = (e.body as { detail?: { status?: unknown } } | undefined)?.detail?.status;
  const d = text(detail);
  return d && /^[a-z0-9_]{2,60}$/.test(d) ? d : undefined;
}

const OPENAI_NAMES =
  /^(APIError|APIConnectionError|APIConnectionTimeoutError|RateLimitError|InternalServerError|AuthenticationError|PermissionDeniedError|BadRequestError|NotFoundError|UnprocessableEntityError|ConflictError)$/;
const PROGRAMMING = /^(TypeError|ReferenceError|RangeError)$/;
const NET_CODES = /^(ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EPIPE|ENETUNREACH|EHOSTUNREACH|UND_ERR_SOCKET|UND_ERR_CLOSED)$/;
const TIMEOUT_CODES = /^(ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|57014)$/;

/** Our own error messages, cleaned for the log: no quoted text, no emails or long numbers, short. */
export function cleanMessage(message: string): string {
  return message
    .replace(/(["'`])(?:(?!\1).){0,400}\1/g, "…")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\+?\d(?:[\s().-]*\d){6,}/g, "[number]")
    .replace(/sk-[A-Za-z0-9_*-]+/g, "[key]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

/** Which service an error came from, when the caller doesn't know. */
function guessService(all: Errish[], message: string): Service {
  const names = all.map((e) => text(e.name) ?? "");
  if (names.some((n) => n.startsWith("ElevenLabs"))) return "speech";
  if (names.some((n) => OPENAI_NAMES.test(n)) || /^OpenAI\b/.test(message)) return "ai";
  if (names.some((n) => n.startsWith("Storage")) || /storage|upload url|download/i.test(message)) return "storage";
  if (names.some((n) => n === "PostgrestError") || /\b(lookup|count|insert|save|delete|update|claim|history)\b.*failed/i.test(message))
    return "database";
  if (/^ZodError$|^SyntaxError$/.test(names[0] ?? "")) return "ai";
  return "app";
}

/**
 * What failed and why, in plain words. `service` is a hint from the caller (the step that failed);
 * a programming error (TypeError and friends) is always blamed on our own code.
 */
export function describeFailure(e: unknown, service?: Service): Failure {
  const all = chain(e);
  const top = all[0] ?? {};
  const name = text(top.name) ?? (e instanceof Error ? e.name : typeof e);
  const message = text(top.message) ?? (typeof e === "string" ? e : "");
  const status = all.map(httpStatus).find((s) => s !== undefined);
  const code = all.map(codeOf).find((c) => c !== undefined);
  const isProvider = status !== undefined || all.some((x) => OPENAI_NAMES.test(text(x.name) ?? "") || (text(x.name) ?? "").startsWith("ElevenLabs"));
  // Node reports a network failure as TypeError("fetch failed"): that is the service, not our code.
  const isNetwork = /fetch failed/i.test(message) || all.some((x) => NET_CODES.test(text(x.code) ?? "") || TIMEOUT_CODES.test(text(x.code) ?? ""));
  const svc: Service = PROGRAMMING.test(name) && !isProvider && !isNetwork ? "app" : (service ?? guessService(all, message));
  const S = SERVICE_NAMES[svc];
  const http = status ? ` (HTTP ${status})` : "";
  const tech = { name, ...(status ? { status } : {}), ...(code ? { code } : {}) };
  const out = (kind: FailureKind, why: string): Failure => ({ kind, service: svc, retryable: isRetryable(kind), why, tech });

  const anyName = (re: RegExp) => all.some((x) => re.test(text(x.name) ?? ""));
  const anyCode = (re: RegExp) => all.some((x) => re.test(text(x.code) ?? ""));

  // 1. Only the owner can fix these: credit, keys, permissions, a missing setting.
  if (status === 402 || /quota|insufficient_quota|billing/i.test(code ?? ""))
    return out("setup", `${S} refused because the account is out of credit or over its plan limit${http}. Top it up or raise the limit.`);
  if (status === 401 || status === 403)
    return out("setup", `${S} rejected our API key or permissions${http}. Check the key in the server settings.`);
  if (!isProvider && /is not set|secret key missing|URL or secret key missing/i.test(message))
    return out("setup", `A server setting is missing: ${cleanMessage(message)}.`);

  // 2. Slow, busy or broken services: these usually pass, so the student can try again.
  if (anyName(/timeout/i) || anyCode(TIMEOUT_CODES) || status === 408 || status === 504 || /timed? ?out|timeout/i.test(message))
    return out("timeout", `${S} took too long to answer${http}.`);
  if (status === 429 || status === 529 || /too_many_concurrent|system_busy|rate_limit/i.test(code ?? "") || /too many connections|remaining connection slots/i.test(message))
    return out("busy", `${S} is overloaded or we went over its rate limit${http}, even after retrying.`);
  if (status !== undefined && status >= 500) return out("down", `${S} had a problem on its side${http}.`);
  if (anyName(/^APIConnectionError$/) || anyCode(NET_CODES) || /fetch failed|network|socket hang up|getaddrinfo/i.test(message)) {
    const net = all.map((x) => text(x.code)).find((c) => c && NET_CODES.test(c));
    return out("down", `We couldn't reach ${S} (${net ?? "connection failed"}).`);
  }

  // 3. Everything else is ours to fix.
  if (status !== undefined && status >= 400) {
    const audio = svc === "speech" ? " or an audio file it can't read" : "";
    return out("bug", `${S} rejected the request as invalid${http}. Likely a bug on our side${audio}.`);
  }
  if (/^(ZodError|SyntaxError)$/.test(name) || /^OpenAI (returned|refused)/.test(message))
    return out("bug", `${S} gave an answer we couldn't use (${/^OpenAI refused/.test(message) ? "it refused" : name}).`);
  const detail = !isProvider && message ? `: ${cleanMessage(message)}` : "";
  return out("bug", `Unexpected error in ${S} (${name}${detail}).`);
}

// ---------- What the student sees ----------
// Calm, short, true. No dashes (CLAUDE.md rule 7). Every line says the work is safe and what to do.

/** The feedback screen, when getting feedback for a recording failed. */
export const RECORDING_FAILED: Record<FailureKind, { title: string; body: string }> = {
  busy: {
    title: "Lots of people are practising right now.",
    body: "Your recording is safe, so you don't need to record it again. Try again in a minute.",
  },
  down: {
    title: "Our listening service is having trouble.",
    body: "Your recording is safe, so you don't need to record it again. Try again in a few minutes.",
  },
  timeout: {
    title: "That took longer than it should.",
    body: "Your recording is safe. Try again. It usually works the second time.",
  },
  setup: {
    title: "Feedback is paused for a moment.",
    body: "Something on our side needs fixing. Your recording is safe, so come back later and tap Try again.",
  },
  bug: {
    title: "That's on us. Your recording is safe.",
    body: "Something went wrong while we listened. Nothing is lost, so you don't need to record it again.",
  },
};

export type MessageContext = "upload" | "chat" | "general";

/** The message for a failed request, by where it happened. */
export function failureMessage(kind: FailureKind, context: MessageContext): string {
  if (context === "upload") {
    const safe = "Your recording is safe on this phone.";
    return {
      busy: `Last Row is very busy right now. ${safe} Try the upload again in a minute.`,
      down: `Part of Last Row is having trouble right now. ${safe} Try the upload again in a few minutes.`,
      timeout: `That took too long. ${safe} Try the upload again.`,
      setup: `Uploads are paused while we fix something. ${safe} Try again later.`,
      bug: `Something went wrong on our side. ${safe} Try the upload again.`,
    }[kind];
  }
  if (context === "chat") {
    const free = "This question didn't count toward today's limit.";
    return {
      busy: `The coach is very busy right now. Wait a moment and ask again. ${free}`,
      down: `The coach can't answer right now because a service it relies on is having trouble. Try again in a few minutes. ${free}`,
      timeout: `The coach took too long to answer. Ask again. ${free}`,
      setup: `The coach is paused while we fix something. Try again later. ${free}`,
      bug: `Something went wrong on our side. Ask again. ${free}`,
    }[kind];
  }
  return {
    busy: "Last Row is very busy right now. Please try again in a minute.",
    down: "Part of Last Row is having trouble right now. Please try again in a few minutes.",
    timeout: "That took too long. Please try again.",
    setup: "Something on our side needs fixing. Please try again later.",
    bug: "Something went wrong on our side. Please try again.",
  }[kind];
}

/** When the phone itself has no connection. */
export const OFFLINE = {
  upload: "You're offline. Your recording is safe on this phone. Try again when you're connected.",
  chat: "You're offline. Check your connection and ask again.",
  page: "You seem to be offline. Check your connection, then try again.",
} as const;

// ---------- The recordings.error column ----------
// A failed recording stores "<step>:<kind>", e.g. "transcribe_failed:busy". Rows from before this
// change hold only the step ("transcribe_failed"); they read as "bug", the old generic message.

export const failureCode = (step: string, kind: FailureKind) => `${step}:${kind}`;

export function failureKindOf(error: string | null | undefined): FailureKind {
  const kind = error?.split(":")[1];
  return KINDS.includes(kind as FailureKind) ? (kind as FailureKind) : "bug";
}

// ---------- Logged out, or just can't tell? ----------

/**
 * True when a Supabase auth check failed because the service couldn't be reached or answered
 * badly (a network blip, an outage), not because the session is missing or invalid. Then the
 * student is NOT logged out: say "try again", never "please log in again".
 */
export function isAuthTrouble(error: unknown): boolean {
  if (!error) return false;
  const name = (error as { name?: unknown }).name;
  if (name === "AuthRetryableFetchError") return true;
  return describeFailure(error, "database").retryable;
}
