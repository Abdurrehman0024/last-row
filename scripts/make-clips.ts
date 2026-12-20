// Cuts the audio-only "Hear Waqas do it" clips from the lecture recording, then (with --verify)
// transcribes each finished clip with ElevenLabs Scribe and writes content/clips.json.
//
// The recording and the clips are private (private/ is gitignored); only content/clips.json is committed.
// Video times were measured against Scribe word timestamps: video time ~= transcript time - 916 s
// (the Meet transcript starts ~15 min before the recording: its "Session ended after 00:01:43" gap).
//
// Run from the project folder:
//   FFMPEG_PATH=/path/to/ffmpeg npx tsx --env-file=.env.local scripts/make-clips.ts [--ffmpeg <path>] [--only <id>] [--verify]
// Then upload with scripts/setup-clips-bucket.ts.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

type Fix = "structure" | "pauses" | "none" | "vocal_variety";
type Cut = {
  id: string;
  fix: Fix;
  card: number; // content/cards.md card number
  title: string;
  lectureTime: string; // transcript.md timestamp of the chunk the words are in
  start: number; // seconds in the recording (sentence boundary, a little silence before the first word)
  end: number; // seconds in the recording (just after the last word)
  intended: string; // the lecture words this clip must contain (checked against the clip's transcription)
  primary: boolean; // the clip the app should play for this fix
  unused?: boolean; // made, but the fix is hidden in the app
};

export const VIDEO = "private/lecture/10X your Speaking Skills with Gen AI - 2025_12_28 09_40 PKT - Recording.mp4";
export const OUT_DIR = "private/lecture/clips";
export const MANIFEST_OUT = "content/clips.json";

// Audio settings: mono AAC in .m4a, ~64 kbps, 150 ms fades, two-pass loudnorm to about -16 LUFS.
const FADE = 0.15;
const LOUDNESS = { I: -16, TP: -1.5, LRA: 11 };
const AUDIO_ARGS = ["-vn", "-ac", "1", "-ar", "48000", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart"];

export const CUTS: Cut[] = [
  {
    id: "structure",
    fix: "structure",
    card: 5,
    title: "I have two opinions on this",
    lectureTime: "01:34:59",
    start: 4777.75,
    end: 4795.7,
    intended:
      "In any lecture, in any meeting, if a boss asks you for your opinions, don't just go start saying anything. I think this. No, take your time, think, and then I have two opinions on this thing. Let me go step by step. Number one, tuck tuck tuck tuck tuck. Number two, tuck tuck tuck tuck tuck, and then end it.",
    primary: true,
  },
  {
    id: "structure-b",
    fix: "structure",
    card: 5,
    title: "Open the loop and close it",
    lectureTime: "01:38:11",
    start: 4996.15,
    end: 5018.85,
    intended:
      "Closed loop solution. Always open loop and close it. Use numbers and transitions. How to do it? Say I have three points. The listener mind creates a mental bracket. They now listen fully until the loop closes. Why it works? It removes the anxiety from the listener. It forces full attention. It increases retention.",
    primary: false,
  },
  {
    id: "pauses",
    fix: "pauses",
    card: 10,
    title: "Pause midway",
    lectureTime: "01:56:25",
    start: 6087.2,
    end: 6107.75,
    intended:
      "This is your fifth tonal pattern. It is called pause. Because whisper only goes until a certain place. After that, pause is the ultimate champion tonal pattern. Just pause midway and let people wonder what he's going to say next.",
    primary: true,
  },
  {
    id: "pauses-b",
    fix: "pauses",
    card: 10,
    title: "He does the pause",
    lectureTime: "01:56:25",
    start: 6075.15,
    end: 6091.35,
    intended:
      "But if you really really really want everybody to remember what you're going to say, you know what you're going to say? This is your fifth tonal pattern. It is called pause.",
    primary: false,
  },
  {
    id: "none",
    fix: "none",
    card: 10,
    title: "Add two more seconds",
    lectureTime: "01:59:53",
    start: 6325.7,
    end: 6340.05,
    intended:
      "Whatever feels like a normal pause, add two more seconds. Pause creates importance. Silence forces processing. People don't remember words, they remember how words were delivered.",
    primary: true,
  },
  {
    id: "emphasis",
    fix: "vocal_variety",
    card: 9,
    title: "The most beautiful beach",
    lectureTime: "01:54:06",
    start: 5968.55,
    end: 5990.1,
    intended:
      "If I tell you that Melbourne has the most beautiful beach, very difficult to create an image. If I tell you, Melbourne has the most beautiful beach, now there is an image of a beautiful beach. That is the difference. Human mind learns with imagery.",
    primary: true,
    unused: true,
  },
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function run(ffmpeg: string, args: string[]): string {
  const r = spawnSync(ffmpeg, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${r.stderr.slice(-2000)}`);
  return r.stderr;
}

function cut(ffmpeg: string, c: Cut): string {
  const dur = +(c.end - c.start).toFixed(3);
  const fades = `afade=t=in:st=0:d=${FADE},afade=t=out:st=${(dur - FADE).toFixed(3)}:d=${FADE}`;
  const ln = `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA}`;
  // Fast seek before -i; the audio is decoded and trimmed exactly to start/duration.
  const input = ["-hide_banner", "-nostdin", "-y", "-ss", String(c.start), "-i", VIDEO, "-t", String(dur)];

  // Pass 1: measure.
  const log = run(ffmpeg, [...input, "-vn", "-af", `${fades},${ln}:print_format=json`, "-f", "null", "-"]);
  const json = log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1);
  const m = JSON.parse(json);

  // Pass 2: apply with the measured values (linear normalisation).
  const out = join(OUT_DIR, `${c.id}.m4a`);
  const ln2 =
    `${ln}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}` +
    `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`;
  run(ffmpeg, [...input, "-af", `${fades},${ln2}`, ...AUDIO_ARGS, out]);
  return out;
}

function probeDuration(ffmpeg: string, file: string): number {
  // ffmpeg prints "Duration: hh:mm:ss.xx" for the input; avoids needing ffprobe.
  const r = spawnSync(ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8" });
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(r.stderr);
  if (!m) throw new Error(`no duration for ${file}`);
  return +(+m[1] * 3600 + +m[2] * 60 + +m[3]).toFixed(2);
}

function measureLoudness(ffmpeg: string, file: string): number {
  const log = run(ffmpeg, ["-hide_banner", "-nostdin", "-i", file, "-af", "loudnorm=print_format=json", "-f", "null", "-"]);
  return +JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1)).input_i;
}

type ScribeWord = { text: string; type: "word" | "spacing" | "audio_event"; speaker_id?: string };

async function scribe(file: string, c: Cut): Promise<{ text: string; words: ScribeWord[] }> {
  const cache = `${file}.${c.start}-${c.end}.scribe.json`; // keyed on the cut, so a new cut is re-checked
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY must be set for --verify");
  const form = new FormData();
  form.append("model_id", "scribe_v2"); // same model as lib/engine/transcribe.ts
  form.append("timestamps_granularity", "word");
  form.append("diarize", "true");
  form.append("tag_audio_events", "true");
  form.append("file", new Blob([readFileSync(file)], { type: "audio/mp4" }), basename(file));
  const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": key },
    body: form,
  });
  if (!r.ok) throw new Error(`Scribe ${r.status}: ${await r.text()}`);
  const res = await r.json();
  writeFileSync(cache, JSON.stringify(res, null, 1));
  return res;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/gonna/g, "going to")
    .replace(/\btuck\b/g, "tuk")
    .replace(/[^a-z0-9' ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);

// Share of the intended words found, in order, in the transcription (tolerates small slips).
function coverage(intended: string, heard: string): number {
  const a = norm(intended);
  const b = norm(heard);
  // Longest common subsequence length.
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length] / a.length;
}

// Clean display text: no em/en dashes, no audio-event tags, single spaces.
function displayText(words: ScribeWord[]): string {
  return words
    .filter((w) => w.type !== "audio_event")
    .map((w) => w.text)
    .join("")
    .replace(/\s*(\u2014|\u2013|--)\s*/g, "... ") // em/en dashes and "--" (Scribe's cut-off marker)
    .replace(/(\w)- /g, "$1... ") // a cut-off word like "ex- until"
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([^.?!"])$/, "$1.");
}

const hms = (s: number) => new Date(Math.floor(s) * 1000).toISOString().slice(11, 19);

async function main() {
  const ffmpeg = arg("--ffmpeg") ?? process.env.FFMPEG_PATH;
  if (!ffmpeg) throw new Error("pass --ffmpeg <path> or set FFMPEG_PATH");
  if (!existsSync(VIDEO)) throw new Error(`recording not found: ${VIDEO}`);
  mkdirSync(OUT_DIR, { recursive: true });
  const only = arg("--only");
  const verify = process.argv.includes("--verify");
  const cuts = CUTS.filter((c) => !only || c.id === only);

  const entries = [];
  let failed = false;
  for (const c of cuts) {
    const file = cut(ffmpeg, c);
    const duration = probeDuration(ffmpeg, file);
    const lufs = measureLoudness(ffmpeg, file);
    console.log(`${c.id}: ${hms(c.start)}-${hms(c.end)} ${duration}s ${lufs} LUFS -> ${file}`);
    if (!verify) continue;

    const res = await scribe(file, c);
    const spoken = res.words.filter((w) => w.type === "word");
    const speakers = [...new Set(spoken.map((w) => w.speaker_id))];
    const events = res.words.filter((w) => w.type === "audio_event").map((w) => w.text);
    const text = displayText(res.words);
    const cov = coverage(c.intended, text);
    const ok = speakers.length === 1 && cov >= 0.9 && duration >= 10 && duration <= 25;
    if (!ok) failed = true;
    console.log(`  ${ok ? "OK" : "CHECK"} coverage=${(cov * 100).toFixed(0)}% speakers=${speakers.join(",")} events=${events.join(",") || "none"}`);
    console.log(`  "${text}"`);
    entries.push({
      id: c.id,
      fix: c.fix,
      file: `${c.id}.m4a`,
      lectureTime: c.lectureTime,
      videoTime: hms(c.start),
      videoEnd: hms(c.end),
      start: c.start,
      end: c.end,
      duration,
      text,
      card: c.card,
      title: c.title,
      primary: c.primary,
      ...(c.unused ? { unused: true } : {}),
    });
  }

  if (verify && !only) {
    writeFileSync(MANIFEST_OUT, JSON.stringify(entries, null, 2) + "\n");
    console.log(`wrote ${MANIFEST_OUT}`);
  }
  if (failed) {
    console.error("some clips need a manual check (see CHECK lines)");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("make-clips FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
