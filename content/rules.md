# Last Row feedback rules, grounded in the lecture

Source of truth: Waqas Hassan, "10X your Speaking Skills with Gen AI", 28 Dec 2025.
Times are transcript timestamps. Quotes are Waqas's words, lightly cleaned of transcript slips.
No participant names or personal stories belong in this file.

Status: DRAFT, waiting for Waqas's approval (plan item W3).
Numbers marked GUESS are not from the lecture. Only Waqas can make them official.

## 1. Structure: the closed loop (checked first)

Lecture (01:29:22 to 01:44:58):
- "Structure is everything." "This is literally 80% of everything." (01:43:49)
- "Within the first one to two lines you actually tell how many points that you have to cover ...
  then you go bullet point by bullet point by saying number one this, number two this, number three
  this, and then you end that loop by making a call back." (01:33:51)
- Example: "I have two opinions on this thing. Let me go step by step. Number one ... Number two ...
  and then end it." (01:34:59)
- Why it works: when listeners don't know how long you will speak, "their mind keeps drifting.
  Is he ending? What should I reply? When is my turn?" A closed loop "removes the anxiety from the
  listener. It forces full attention. It increases retention." "If the listener knows the ending,
  they stay till the end." (01:38:11)
- "Use numbers and transitions", such as however, on the other hand, therefore. (01:38:11)

Engine rule (judge.ts): opensLoop, numbersPoints, closesLoop.
Landed = all three. Almost = two. Not yet = one or none.

## Asking for a new recording

Under 20 seconds, not English, fewer than 40 words a minute, or clarity under MIN_CLARITY (0.75).
Background noise is NOT detected yet: everyday noise is transcribed with high confidence, so
clarity stays high. Deferred on 2026-12-20; the clarity check remains only for badly garbled audio.

## 2. Pauses (tonal pattern 5)

Lecture (01:56:25 to 01:59:53):
- "Pause is the ultimate champion tonal pattern."
- "Just pause midway and let people wonder what he's going to say next ... the moment you pause
  mid-sentence, everybody is going to listen."
- "Whatever feels like a normal pause, add two more seconds. Pause creates importance. Silence
  forces processing."

Engine rule: a gap of MIN_PAUSE or more between words (1.0 s), labelled deliberate or
hesitation by the language model. Landed = 2 or more deliberate pauses a minute (GUESS).
MIN_PAUSE checked on real recordings: planned pauses measured 1.44 to 3.06 s; ordinary gaps
between words never went above 0.72 s. 1.0 s sits safely between them.
Note: a deliberate pause can sit mid-sentence, right before the important word. That is what
the lecture teaches, so a mid-sentence pause is not automatically a hesitation.

## 3. Vocal variety (tonal patterns 3 and 4): HIDDEN in this version

Hidden on 2026-12-20, using the guide's Step 4 fallback ("hide vocal variety and ship with two
checks"). On the real sample recordings, the per-letter timing measure flagged mostly the last
word of each phrase, which every speaker slows down on, so the robotic sample scored as many
stretched words as the expressive one. Real emphasis showed up more as a short pause before the
key word, and probably as pitch and loudness, which this version cannot measure. The coach never
chooses it as the fix and never comments on it. The lecture content below stays for later.

Lecture (01:51:44 to 01:55:19, summary at 01:59:53):
- Varying speeds: "Unimportant words compressed, important words slowed." "Speed variation keeps
  the brain engaged."
- Emphasis and extend: "Stretch the keyword. Creates a mental image. Controls what audience
  remembers." Example: "Melbourne has the most beautiful beach." Also "I can't live without a black
  coffee."
- "You only need one word in a sentence or many sentences that you want your listener to create an
  image of." (01:55:19)

Engine rule (measure.ts): a word of 4+ letters is stretched when it takes STRETCH times longer per
letter than the speaker's own median (GUESS: 1.6). Landed = 2 or more stretched words a minute (GUESS).
Known gap: code does not check that the stretched word is a key word.

## Waqas's own model of good feedback (02:58:47 to 03:00:50)

Waqas demonstrated his AI coach live. He spoke on "one morning routine that changed my life":
"Here are the two reasons ... Number one ... Number two ..." The coach replied in three parts:
- What you did well: "You did a fantastic job opening a loop. You said, 'Here are two reasons', which
  gave a clear structure and really helped the listener follow along."
- What limited your impact: "You mostly kept a similar tone throughout ... adding a tiny pause after
  each of your reasons would have given them a bit more weight."
- "One high leverage fix for the next attempt. Focus on using a slight pause after each key point."
Waqas's verdict: "I loved the feedback."

This is the shape Last Row follows: one win that quotes the speaker, one gap, one fix for next time.

## Choosing the one fix

- Order: structure, then pauses. (Vocal variety would come third, but it is hidden.) Structure is
  "80% of everything".
- A fix stays until it lands in two recordings (GUESS: number of recordings).
- "Don't redo the video. Just keep going onto the next topic." (02:53:50) The fix is always for the
  next topic, never a redo.

## Never comment on

- Accent: "Accent does not matter." "People are attracted to originality, not imitation."
  (01:14:10 to 01:16:43)
- Natural pitch: "Please stop changing your voice quality." "Your natural pitch is the safest and most
  powerful." (01:17:48 to 01:18:53)
- Overall speed: "Speed does not matter. If anything ... it's actually going slow." "Fluency means
  thinking clearly and speaking in a structured manner." (01:20:31)
- Introversion: "Introversion and extroversion has nothing to do with the speaking skills."
  (01:23:07 to 01:25:36)
- Stammering and stuttering: Waqas treats them with care as social-confidence issues, not faults:
  "be the vulnerable one ... I might stutter a bit but I'm working on it ... but do the practice",
  with two to three minutes of private recording a day. (03:14:00 to 03:16:07)
- Enthusiasm and energy (pattern 1), whisper (pattern 2), volume and "speak for the last row",
  breathing, hands, eye contact: taught in the lecture but not measured from audio in this version,
  so the coach stays silent on them.
- Grammar, filler words and scores: not taught as feedback topics in the lecture.

"Confidence comes from understanding the psychology, not fixing imaginary flaws." (01:27:14)

## Practice

- "One minute table topics with camera": "pick one topic, speak for exactly one minute, follow the
  structure, tonality, volume, engagement, record it on camera ... the camera adds real pressure."
  Not a mirror: "mirror does not give you feedback." (02:51:46)
- "Confidence is not built by motivation. It is built by repetitions." (00:45:46)
- Aim for "10 to 12 in a 30-day period". "One to three minutes every day." (02:54:44)
