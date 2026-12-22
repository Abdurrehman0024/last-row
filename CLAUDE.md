# Last Row: project guide for Claude

Read this first in every session. Also read AGENTS.md (Next.js 16 rules).

## What this is
Last Row is a phone-first web app that coaches public speaking using ONE lecture by Waqas Hassan
("10X your Speaking Skills with Gen AI", 28 Dec 2025). Goal: 10 to 12 recordings per student in 30 days,
one fix at a time. Three roles:
- Feedback partner: a 1 to 3 minute recording in, one win, one gap, one fix (for the NEXT topic) out.
- Teaching assistant: answers, examples and quizzes from the lecture only.
- Accountability partner: three practice days a week, one email on a missed day (logic only so far).

Owner: Abdur Rehman (GitHub Abdurrehman0024, repo last-row, branch main).

## Non-negotiable rules
1. The lecture is the single source of truth. Nothing in judgement, feedback or teaching may be invented,
   hardcoded on a whim or assumed. Every rule, example, gap, fix and fallback line must trace to the
   lecture with a timestamp (see content/rules.md and content/cards.md).
2. Engine rules: code measures the audio; the model only answers yes/no on structure and labels pauses;
   code scores checks and picks the ONE fix (structure, then pauses); the model writes win/gap/fix;
   code verifies every quote exists in the transcript, length < 70 words, no banned topics, fix is for the
   next topic; after two failed tries use the fixed fallback text (in Waqas's words).
3. Never comment on accent, grammar, pitch, overall speed, volume, energy, filler words, stammering,
   introversion. Never show scores or charts. The coach is not Waqas.
4. Only lib/llm.ts may import the OpenAI SDK.
5. Never add a special case for one sample; improve the general rule or prompt.
6. Git: NO "Co-Authored-By: Claude" (or any Claude attribution) in commits or PRs. Stage files by path.
   Never commit .env.local, samples/, private/, .next/, audio or video.
7. Design: minimal, efficient, only what adds value. NO em or en dashes in any UI copy (model text is
   cleaned at display time by noDashes() in lib/ui/plain-text.ts). No typical AI-website look (no
   gradients, glows, emoji, filler). Colours INSPIRED by Kaabil (https://kaabil.school),
   not a copy (owner, 2026-12-23: never their fonts, square capital-letter buttons or colour
   strip). Cream #F7F4EC and white, black text and main buttons, rust (#8D4635) small labels; recording
   turns deep teal (.tone-dim in app/globals.css). Yellow (#FFDE59) ONLY for the record/stop button and
   "Your one fix", never as text on a light background. Our own: Inter font only, rounded shapes.
   Their logo appears in ONE place, at the owner's request: the block mark as the tab icon (app/favicon.ico).
   44 px targets, 4.5:1 contrast, reduced motion respected.
   Errors stay calm: bold message + a small shake, no red boxes (owner rejected the alarming version).
8. Before marking anything done, run its tests/checks yourself and show the evidence.

## Decisions already made (and why)
- Model: OpenAI gpt-5.4-mini (no "gpt-5.5-mini" exists in the API). Reasoning effort "none", no
  temperature (not supported), strict JSON schema, 30 s timeout.
- MIN_PAUSE stays 1.0 s: real deliberate pauses measured 1.44 to 3.06 s, normal gaps never above 0.72 s.
- Vocal variety is HIDDEN (decide.ts ORDER = structure, pauses): timing could not tell real emphasis
  from end-of-phrase slowing on real recordings. Guide's own fallback.
- Noise detection deferred: everyday noise is transcribed with high confidence, so clarity can't refuse
  it. Sample 5's live test is skipped on purpose.
- Off-lecture questions: speaking-related → "Waqas didn't cover this in the lecture." + at most 2 plain
  sentences (no lecture techniques). Unrelated (code, maths, medical, politics...) → one-line redirect.
  Physical-health questions are "unrelated", never "distress".
- Support address for students in distress: the SUPPORT_EMAIL env var (never in the code). The reply is
  fixed text (distressReply in lib/assistant/chat.ts), never coaching. Danger → emergency line FIRST.
  It is sent even at the daily limit and never counted (chat_messages.counted = false).
- Chat (2026-12-23): the last 10 messages go with every request. The quiz is remembered in the
  quiz_sessions table (lib/assistant/quiz.ts): 5 questions, code picks the card, the model grades against
  expected_points. "Another example" is the one place the coach writes its own example (owner's request):
  new, in the student's job, showing an idea from the cards.
- The win names ONE speaking move with the student's words (winProblem in lib/engine/write.ts). "Stretched
  or slowed a key word" is not offered while vocal variety is hidden.
- Home's "Your one fix" is the latest feedback's own fix text, word for word (homeSummary.latestFix).
- Guardrails (lib/guardrails/): shared policy appended to every prompt; code pre-checks (small talk,
  jailbreak phrases, too long, non-English) with no model call; OpenAI Moderation on questions,
  transcripts (sentence by sentence), answers and feedback with tuned thresholds; 120-word answers.
- Recording: one tap on Home starts recording in place (like a phone voice recorder); /record redirects
  to /home. Takes are kept in IndexedDB until the upload succeeds.
- Accounts (2026-12-22): email + password, no magic link. /signup creates the account already
  confirmed (secret key, no confirmation email, owner's choice) and signs in → /welcome. /login,
  /forgot-password (reset email, same answer for unknown emails) → /auth/confirm → /reset-password.
  Checks and calm error wording in lib/auth.ts; actions in app/login/actions.ts.
- Welcome: no pre-selected practice days.
- Lecture clips ("Hear Waqas do it"): audio only, cut from the lecture video, verified, stored in the
  private Supabase bucket "clips"; manifest content/clips.json. Video time = transcript time - 916 s.
  Shown on the feedback screen under "What Waqas teaches": lib/clips.ts picks the primary clip for
  the fix (code, no model); GET /api/clips/[id]/audio gives a 10 min signed URL, students only,
  only those 3 clips (vocal variety stays hidden).
  Welcome greeting from Waqas: skipped for now.
- Step 8 gate items deferred by the owner: recordings from two other people (one strong accent),
  noise sample, Waqas's approval.
- Failures and fallbacks: lib/failures.ts turns any error into a kind (busy, down, timeout, setup,
  bug), a plain sentence for the owner and a calm message for the student. recordings.error holds
  "<step>:<kind>" ("transcribe_failed:busy"); the feedback screen words it by kind and retries once
  by itself (15 to 30 s) for busy/down/timeout. processRecording has a 100 s budget (route max 120 s);
  ElevenLabs is set to 45 s per try with one retry (its default was 240 s). Pages that crash show
  app/error.tsx (Try again, Back to today).
- Event log: lib/log.ts report() writes plain-words events (failures, writer/answer fallbacks, safety
  check outages, phone-side upload/connection problems via POST /api/log, page crashes via
  instrumentation.ts) to the console and the app_events table. Never speech, questions, answers or
  keys: provider error messages are never copied (they can echo a key). Self-harm routing is
  deliberately NOT logged (sensitive). report() never throws.

- Hosting (2026-12-22): Vercel project "last-row" (account abdurrehman0024, Hobby plan; Pro planned), live at
  https://last-row-bay.vercel.app. Functions run in dub1 (Dublin, vercel.json) next to Supabase
  (eu-west-1, Ireland; moved from bom1 on 2026-12-23 after finding the database is not in Mumbai). Every push to main deploys to production; other branches get preview URLs. Env vars
  (listed below) are set for production and preview. Live checks take --base=https://last-row-bay.vercel.app.

## Where things live
- lib/engine/: transcribe, measure, judge, decide, write, quotes, index (coach()). The core.
- lib/assistant/: lecture cards loader + ask() (teaching assistant). lib/chat/: chat API service.
- lib/guardrails/: policy, classify, moderate. lib/recordings/: service, rules, library, recorder-ui.
- lib/supabase/: client (publishable key), server (cookies), admin (secret key, server-only).
- app/: login (+ signup, forgot-password, reset-password), auth/confirm, welcome, home (+ recorder.tsx), recordings (list + [id] feedback), ask, api/*.
- components/: screen, record-button, spotlight, waiting, week-dots, notice, ui/* (shadcn-style).
- content/: cards.md (18 lecture cards), rules.md, topics.json, clips.json,
  assistant-questions.json, redteam.json.
- supabase/schema.sql + supabase/migrations/002_process_recording.sql (both already applied).
  supabase/migrations/003_app_events.sql (applied 2026-12-21; checked: server writes and reads,
  students and signed-out visitors are refused).
  supabase/migrations/004_quiz_and_support.sql (applied; checked 2026-12-23).
- NOT in git (copy by hand between machines): .env.local, samples/ (5 test recordings + cached
  transcripts), private/lecture/ (full transcript with participant names, notes, the lecture video,
  clips). private/ contains personal data: never copy names or personal stories into content/.
  Read the transcript WHOLE when you need it, never section by section.

- Supabase project ljhuvtmxnoevauajfwmm moved to the AiForAll organization (Pro plan) on 2026-12-23.
  Same URL and keys. The owner's account is Developer there; compute changes need the org Owner.

## Env var names (.env.local, never print or commit)
ELEVENLABS_API_KEY, OPENAI_API_KEY, OPENAI_MODEL, NEXT_PUBLIC_SUPABASE_URL,
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, SUPPORT_EMAIL.

## Commands
- Offline tests: `npx vitest run` (about 280 pass). On Windows run from PowerShell if Git Bash reports
  "failed to find the current suite" (drive-letter casing quirk).
- Type check: `npx tsc --noEmit -p .`   Build: `npx next build`   Dev: `npm run dev` (port 3000).
- Live checks (need .env.local and a running dev server; each creates and deletes its own test users):
  `npx tsx --env-file=.env.local scripts/check-security.ts`
  `npx tsx --env-file=.env.local scripts/check-recordings.ts --base=http://localhost:3000`
  `npx tsx --env-file=.env.local scripts/check-chat.ts --base=http://localhost:3000`
  `npx tsx --env-file=.env.local scripts/check-library.ts --base=http://localhost:3000`
- AI evaluation (cost a little): scripts/judge.ts --runs 3, scripts/write.ts --runs 3,
  scripts/ask.ts --set content/assistant-questions.json, scripts/redteam.ts.
- Engine on one file: `npm run engine -- samples/1.m4a`. Measurements: scripts/measure.ts.
- Event log: `npx tsx --env-file=.env.local scripts/logs.ts [--hours=24] [--level=error] [--area=recording] [--tests]`.
  Check-script users carry app_metadata.test; their events are saved with details.test and hidden
  unless --tests is given.
- Node 22+ is preferred: @supabase/supabase-js fails on Node 20 ("native WebSocket not found").
  On Node 20, prefix commands with `NODE_OPTIONS=--experimental-websocket`.

## Next.js 16 and platform quirks
- proxy.ts replaces middleware. next.config.ts has cacheComponents: true: request data and clock reads
  go inside <Suspense>, and per-request server components call `await connection()` first.
- Previously visited routes keep client state (React Activity): reset UI state on return.
- Windows Smart App Control can block Next's compiler ("Application Control policy"): turn it off.
- Supabase free plan locks email templates; password reset links must be opened in the same browser
  (copy and paste the link) until custom SMTP is set up.

## Open items
- Count deleted recordings toward the daily limit of 3 (delete currently frees a slot).
- Custom SMTP (email service + domain), then the reminder job (lib/reminders.ts logic exists).
- Consent text promises reminder emails: build them before the beta or soften the wording.
- Real iPhone/Android tests on the live site. Job queue before all 500 to 600 students.
- Waqas: approve rules, sample feedback and clips; grade 30 recordings (launch needs 24 of 30).

## Reference docs (owner's claude.ai docs, private)
- Build overview: https://claude.ai/artifact/SjzHCk2UKaLEC2enBb7avM
- Implementation plan: https://claude.ai/artifact/YLjvVCvDGqLzES5UKwxxA8
- Original build guide and plan PDFs: kept outside the repo ("Last Row developer build guide.pdf",
  "Speaking coach implementation plan.pdf").
