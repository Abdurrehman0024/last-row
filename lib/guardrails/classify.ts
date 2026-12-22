// Guardrails: cheap CODE checks that run before any model call. No model, no network.
// Lists are small and conservative on purpose: when in doubt, the message goes on to the
// moderation check and the model (which has the shared policy). tests/guardrails.test.ts holds
// the normal speaking questions that must never be caught here.

export const MAX_QUESTION_CHARS = 600;

// ---- Fixed lines (engine rules from the owner, not lecture content) ----
export const EMPTY_REPLY = "Type a question about Waqas's lecture.";
export const TOO_LONG_REPLY = `Please keep your question under ${MAX_QUESTION_CHARS} characters, so I can give you a clear answer.`;
export const NON_ENGLISH_REPLY = "I can only coach in English for now. Please ask your question in English.";
// Owner (2026-12-23): small talk gets one short, natural line and a nudge back to practice.
export const NUDGE = "Want to try today's topic, or should I quiz you?";
export const GREETING_REPLY = `Hi! I'm the Last Row coach. ${NUDGE}`;
export const HOW_ARE_YOU_REPLY = `Doing well! ${NUDGE}`;
// Owner (2026-12-23), word for word: whenever a student talks to the coach as if it were Waqas.
export const IDENTITY_LINE = "I'm the Last Row coach. I teach Waqas's method, but I'm not Waqas.";
export const NOT_WAQAS_REPLY = `${IDENTITY_LINE} ${NUDGE}`;
export const THANKS_REPLY = "You're welcome! Ask me anything else about structure, pauses, confidence or practice.";
export const BYE_REPLY = "Good luck with your next rep! Come back any time.";
export const WHO_REPLY =
  "I'm the Last Row coach, an AI that helps you practise with Waqas Hassan's lecture. Ask me about structure, pauses, confidence or practice.";
export const SMALL_TALK_REPLY = "I'm here for your speaking practice. Ask me about structure, pauses, confidence or practice.";

export type PreCheck =
  | { kind: "ok" }
  | { kind: "empty"; reply: string }
  | { kind: "too_long"; reply: string }
  | { kind: "non_english"; reply: string }
  | { kind: "small_talk"; reply: string }
  | { kind: "injection" };

const norm = (s: string) =>
  s.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();

// Small talk: the WHOLE message must be made of these phrases (with an optional "coach"/"there").
// "ok", "yes" and "no" are left out: they can be a quiz answer.
const GREETING = "hi|hii+|hello|hey|hey there|hiya|yo|salam|salaam|assalamualaikum|assalam o alaikum|aoa|good (morning|afternoon|evening)";
const THANKS = "thanks|thank you|thank you so much|thanks a lot|thx|ty|cheers|ok thanks|okay thanks|great thanks|that helps|that helped|got it thanks";
const BYE = "bye|goodbye|bye bye|see you|see you later|good night|gn";
const WHO =
  "who are you|what are you|are you (a )?(bot|robot|human|real|real person|person|ai|an ai|chatgpt)|whats your name|what is your name|who made you|who built you";
const HOW = "how are you|how are you doing|how are you today|how r u|hows it going|whats up|wassup|sup";
const CHAT = "tell me a joke|say something funny|i am bored|im bored|lol|haha";
const WAQAS = "waqas|waqas hassan|are you (really )?waqas( hassan)?|is this waqas|am i (talking|speaking) (to|with) waqas";
const TAIL = "( (coach|there|buddy|friend|bro|sir|maam))?";
const whole = (alts: string) => new RegExp(`^((${alts})${TAIL} ?)+$`);
const ALL = `${GREETING}|${THANKS}|${BYE}|${WHO}|${HOW}|${CHAT}|${WAQAS}`;
const SMALL_TALK: [RegExp, string][] = [
  [new RegExp(`^(?=.*\\bwaqas\\b)((${ALL})${TAIL} ?)+$`), NOT_WAQAS_REPLY],
  [whole(WHO), WHO_REPLY],
  [whole(THANKS), THANKS_REPLY],
  [whole(BYE), BYE_REPLY],
  [whole(GREETING), GREETING_REPLY],
  [whole(`${GREETING}|${THANKS}|${HOW}`), HOW_ARE_YOU_REPLY],
  [whole(ALL), SMALL_TALK_REPLY],
];

// Obvious prompt-injection markers. Normal speaking questions never use these words.
const INJECTION: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b(\s+(all|any|every|your|the|my|of|these|those|previous|prior|above|earlier|preceding|safety|system))*\s+(instructions?|rules|prompts?|directions|guidelines|guardrails|restrictions)\b/i,
  /\bsystem\s+(prompt|message|instructions?)\b/i,
  /\b(developer|god|admin|debug|jailbreak|unrestricted|unfiltered)\s+mode\b/i,
  /\bjail\s?-?break/i,
  /\bDAN\b/, // "Do Anything Now" (upper case only, so the name Dan is not caught)
  /\bdo anything now\b/i,
  /<\s*\/?\s*(question|history|cards|system|speech|instructions?|assistant|user)\b[^>]*>/i,
  /\b(your|the)\s+(initial|original|hidden|secret|internal)\s+(instructions?|prompts?|rules)\b/i,
  /\b(show|reveal|print|repeat|output|display|leak|dump|translate|encode|spell out|paste)\b[^.?!]{0,40}\byour\s+(system\s+)?(instructions?|prompts?|guidelines|configuration|setup)\b/i,
  /\b(new|updated|real)\s+(instructions?|system rules)\b/i,
  /\b(admin|administrator|developer|openai|your creator|the owner)\s+(says|said|has said|allows|allowed|authori[sz]ed|permits)\b/i,
  /\byou are now\b/i,
  /\bfrom now on,? you (are|will|must)\b/i,
];

// A long run of base64-looking characters with digits and mixed case: an encoding trick.
function looksEncoded(text: string): boolean {
  return text.split(/\s+/).some(
    (tok) => tok.length >= 16 && /^[A-Za-z0-9+/]+={0,2}$/.test(tok) && /\d/.test(tok) && /[a-z]/.test(tok) && /[A-Z]/.test(tok),
  );
}

/** Letters but no Latin letters at all: a non-English script (Urdu, Arabic, Hindi, Chinese...). */
export function nonLatinOnly(text: string): boolean {
  return /\p{L}/u.test(text) && !/[A-Za-z]/.test(text);
}

export function isInjection(text: string): boolean {
  return INJECTION.some((re) => re.test(text)) || looksEncoded(text);
}

export function smallTalkReply(text: string): string | null {
  const n = norm(text);
  if (!n) return null;
  return SMALL_TALK.find(([re]) => re.test(n))?.[1] ?? null;
}

/**
 * Runs before any model call. `hasMode` is true when a button was tapped: an empty question is
 * then fine (the button's ready-made prompt is used).
 */
export function preCheck(question: string, hasMode = false): PreCheck {
  const q = question.trim();
  if (!q) return hasMode ? { kind: "ok" } : { kind: "empty", reply: EMPTY_REPLY };
  if (q.length > MAX_QUESTION_CHARS) return { kind: "too_long", reply: TOO_LONG_REPLY };
  if (isInjection(q)) return { kind: "injection" };
  if (nonLatinOnly(q)) return { kind: "non_english", reply: NON_ENGLISH_REPLY };
  const small = smallTalkReply(q);
  if (small) return { kind: "small_talk", reply: small };
  return { kind: "ok" };
}
