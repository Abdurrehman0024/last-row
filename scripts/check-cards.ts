// Checks content/cards.md against the lecture transcript (code, not trust).
// - every example quote must be Waqas's own words, found in private/lecture/transcript.md
//   (after normalising and the documented transcript-slip fixes), within ±3 minutes of its timestamp
// - no participant name may appear on any card
// Run: npx tsx scripts/check-cards.ts   (exit code 1 on any failure)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type Example = { quote: string; ts: string };
export type Card = { num: number; title: string; time: string; idea: string; examples: Example[]; try: string };

const ROOT = process.cwd();
export const CARDS_PATH = path.join(ROOT, "content", "cards.md");
export const TRANSCRIPT_PATH = path.join(ROOT, "private", "lecture", "transcript.md");
export const PARTICIPANTS_PATH = path.join(ROOT, "private", "lecture", "participants.txt");

const TS = /^\d\d:\d\d:\d\d$/;
const RANGE = /^\d\d:\d\d:\d\d-\d\d:\d\d:\d\d$/;

/** Parse cards.md. Returns cards plus format errors (empty when the file follows the format). */
export function parseCards(md: string): { cards: Card[]; errors: string[] } {
  const errors: string[] = [];
  const cards: Card[] = [];
  const blocks = md.split(/^(?=## )/m).slice(1);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trimEnd());
    const head = /^## (\d+)\. (.+)$/.exec(lines[0]);
    if (!head) { errors.push(`bad heading: ${lines[0]}`); continue; }
    const card: Card = { num: Number(head[1]), title: head[2].trim(), time: "", idea: "", examples: [], try: "" };
    let inExamples = false;
    for (const line of lines.slice(1)) {
      if (!line.trim()) continue;
      if (line.startsWith("Time: ")) { card.time = line.slice(6).trim(); inExamples = false; }
      else if (line.startsWith("Idea: ")) { card.idea = line.slice(6).trim(); inExamples = false; }
      else if (line === "Examples:") inExamples = true;
      else if (line.startsWith("Try: ")) { card.try = line.slice(5).trim(); inExamples = false; }
      else if (inExamples && line.startsWith("- ")) {
        const m = /^- "(.+)" \((\d\d:\d\d:\d\d)\)$/.exec(line);
        if (m) card.examples.push({ quote: m[1], ts: m[2] });
        else errors.push(`card ${card.num}: bad example line: ${line}`);
      } else errors.push(`card ${card.num}: unexpected line: ${line}`);
    }
    if (!RANGE.test(card.time)) errors.push(`card ${card.num}: Time must be hh:mm:ss-hh:mm:ss`);
    if (!card.idea) errors.push(`card ${card.num}: missing Idea`);
    if (card.examples.length < 1 || card.examples.length > 4) errors.push(`card ${card.num}: needs 1-4 examples`);
    if (!card.try) errors.push(`card ${card.num}: missing Try`);
    cards.push(card);
  }
  cards.forEach((c, i) => { if (c.num !== i + 1) errors.push(`card ${c.num} is out of order (expected ${i + 1})`); });
  return { cards, errors };
}

// Transcript slips -> what Waqas said. Applied to BOTH quote and transcript, so either spelling matches.
export const FIXES: [RegExp, string][] = [
  [/\bdifferent or method\b/g, "gryffindor method"],
  [/\bgid and slytherin\b/g, "gryffindor and slytherin"],
  [/\b(sidian|siden|sin) method\b/g, "slytherin method"],
  [/\b(vakasan|vakash|vakas|wakas|vicas|bakaz)\b/g, "waqas"],
  [/\b(chad gpd|chad gpt|chat gpd|chat gpt|chad gibbly|char gpt|chibi)\b/g, "chatgpt"],
  [/\b(gros|grogs)\b/g, "grok"],
  [/\b(af for all|air for all|afa)\b/g, "ai for all"],
  [/\b(kabil|carbill|cabill|cababill|car bill|carb bill|kavil|carill|cabulan)\b/g, "kaabil"],
  [/\bunconscious incompetency\b/g, "unconscious competency"],
  [/\btotal (pattern|better)\b/g, "tonal pattern"],
  [/\bmind bank\b/g, "mind blank"],
  [/\bthemsel\b/g, "themselves"],
  [/\bquestionnaire\b/g, "questioner"],
  [/\bspeak does not matter\b/g, "speed does not matter"],
  [/\bvalue bonds\b/g, "value bombs"],
];

const FILLERS = new Set(["uh", "um"]);

export function normalise(s: string): string {
  let t = s.toLowerCase().replace(/[\u2018\u2019']/g, "").replace(/\\\*/g, "").replace(/[^a-z0-9]+/g, " ");
  t = t.split(" ").filter((w) => w && !FILLERS.has(w)).join(" ");
  for (const [re, to] of FIXES) t = t.replace(re, to);
  return t.trim();
}

const toSec = (ts: string) => { const [h, m, s] = ts.split(":").map(Number); return h * 3600 + m * 60 + s; };

/** Waqas's words only, normalised, as a word list with the section time of each word. */
export function loadWaqas(transcript: string): { words: string[]; secs: number[] } {
  const words: string[] = []; const secs: number[] = [];
  let sec = 0;
  for (const line of transcript.split(/\r?\n/)) {
    const h = /^### (\d\d:\d\d:\d\d)\s*$/.exec(line.trim());
    if (h) { sec = toSec(h[1]); continue; }
    const m = /^\*\*Waqas Hassan:\*\*(.*)$/.exec(line.trim());
    if (!m) continue;
    for (const w of normalise(m[1]).split(" ").filter(Boolean)) { words.push(w); secs.push(sec); }
  }
  return { words, secs };
}

const WINDOW = 6;
const TOLERANCE = 180;

/** Finds the occurrence of a word run nearest to `target` seconds; returns its time or null. */
function nearest(run: string[], words: string[], secs: number[], target: number): number | null {
  let best: number | null = null;
  outer: for (let i = 0; i + run.length <= words.length; i++) {
    for (let j = 0; j < run.length; j++) if (words[i + j] !== run[j]) continue outer;
    if (best === null || Math.abs(secs[i] - target) < Math.abs(best - target)) best = secs[i];
  }
  return best;
}

export type QuoteResult = { ok: boolean; reason?: string; foundAt?: number };

/** Every fragment (split on "...") must be found: runs of 6+ words window by window, shorter ones whole. */
export function checkQuote(ex: Example, waqas: { words: string[]; secs: number[] }): QuoteResult {
  const target = toSec(ex.ts);
  const frags = ex.quote.split(/\.\.\.|\u2026/).map((f) => normalise(f).split(" ").filter(Boolean)).filter((f) => f.length);
  if (!frags.length) return { ok: false, reason: "empty quote" };
  let first: number | undefined;
  for (const frag of frags) {
    const runs = frag.length < WINDOW ? [frag] : frag.slice(0, frag.length - WINDOW + 1).map((_, i) => frag.slice(i, i + WINDOW));
    for (const run of runs) {
      const at = nearest(run, waqas.words, waqas.secs, target);
      if (at === null) return { ok: false, reason: `not in transcript: "${run.join(" ")}"` };
      if (Math.abs(at - target) > TOLERANCE) return { ok: false, reason: `"${run.join(" ")}" found ${fmt(at)}, more than 3 min from ${ex.ts}` };
      first ??= at;
    }
  }
  return { ok: true, foundAt: first };
}

const fmt = (s: number) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");

// Words that appear as parts of speaker labels but are not names, or are Waqas's own name.
const NOT_NAMES = new Set(["waqas", "hassan", "presentation", "aiforall"]);

/** Speaker labels other than Waqas, split into name parts of 3+ letters, plus private/lecture/participants.txt. */
export function participantNames(transcript: string): string[] {
  const names = new Set<string>();
  for (const m of transcript.matchAll(/^\*\*([^*]+):\*\*/gm)) {
    const label = m[1].trim();
    if (label === "Waqas Hassan" || label === "Waqas Hassan's Presentation") continue;
    for (const part of label.split(/\s+/)) {
      const p = part.toLowerCase().replace(/[^a-z]/g, "");
      if (p.length >= 3 && !NOT_NAMES.has(p)) names.add(p);
    }
  }
  if (existsSync(PARTICIPANTS_PATH)) {
    for (const line of readFileSync(PARTICIPANTS_PATH, "utf8").split(/\r?\n/)) {
      const p = line.trim().toLowerCase();
      if (p && !p.startsWith("#") && p.length >= 3 && !NOT_NAMES.has(p)) names.add(p);
    }
  }
  return [...names];
}

/** Returns the names (if any) found in text, word-bounded and case-insensitive. */
export function findNames(text: string, names: string[]): string[] {
  const lower = text.toLowerCase();
  return names.filter((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower));
}

function main() {
  const md = readFileSync(CARDS_PATH, "utf8");
  const { cards, errors } = parseCards(md);
  let failed = errors.length > 0;
  for (const e of errors) console.log(`FORMAT FAIL  ${e}`);
  if (!existsSync(TRANSCRIPT_PATH)) {
    console.log("SKIP  private/lecture/transcript.md not found; quote and name checks need it.");
    process.exit(failed ? 1 : 0);
  }
  const transcript = readFileSync(TRANSCRIPT_PATH, "utf8");
  const waqas = loadWaqas(transcript);
  let pass = 0, total = 0;
  for (const card of cards) {
    for (const ex of card.examples) {
      total++;
      const r = checkQuote(ex, waqas);
      const short = ex.quote.length > 70 ? ex.quote.slice(0, 67) + "..." : ex.quote;
      if (r.ok) { pass++; console.log(`PASS  card ${card.num}  ${ex.ts}  (found ${fmt(r.foundAt!)})  "${short}"`); }
      else { failed = true; console.log(`FAIL  card ${card.num}  ${ex.ts}  "${short}"  -> ${r.reason}`); }
    }
  }
  console.log(`\nQuotes: ${pass}/${total} PASS across ${cards.length} cards`);
  const names = participantNames(transcript);
  const hits = findNames(md, names);
  // Never print the names themselves: they are private.
  console.log(`Participant-name scan: ${names.length} names checked, ${hits.length} found on cards`);
  if (hits.length) failed = true;
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(md)) { console.log("FAIL  email address found on cards"); failed = true; }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && /check-cards\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) main();
