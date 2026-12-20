import { readFileSync } from "node:fs";

// The lecture cards (content/cards.md, Step 14) are the assistant's only source of teaching.
// Format, one card per "## <n>. <title>" heading:
//   Time: 00:40:03-00:45:46
//   Idea: ...
//   Examples:
//   - "quote" (00:41:05)
//   Try: ...
// Anything before the first "## " is a header and is ignored.

export type CardExample = { quote: string; time: string };
export type Card = {
  n: number;
  title: string;
  time: string;
  idea: string;
  examples: CardExample[];
  try: string;
};

export function parseCards(text: string): Card[] {
  const cards: Card[] = [];
  let card: Card | null = null;
  let field: "idea" | "examples" | "try" | null = null;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const head = line.match(/^##\s+(\d+)\.\s+(.+)$/);
    if (head) {
      card = { n: Number(head[1]), title: head[2].trim(), time: "", idea: "", examples: [], try: "" };
      cards.push(card);
      field = null;
      continue;
    }
    if (!card || !line) continue; // header text before the first card, or a blank line

    const kv = line.match(/^(Time|Idea|Examples|Try):\s*(.*)$/i);
    if (kv) {
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      if (key === "time") { card.time = value; field = null; }
      else if (key === "idea") { card.idea = value; field = "idea"; }
      else if (key === "try") { card.try = value; field = "try"; }
      else field = "examples";
      continue;
    }
    if (field === "examples" && line.startsWith("- ")) {
      const item = line.slice(2).trim();
      const m = item.match(/^(.*?)\s*\((\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?)?)\)\s*$/);
      const quote = (m ? m[1] : item).trim().replace(/^["“]|["”]$/g, "");
      card.examples.push({ quote, time: m ? m[2] : "" });
      continue;
    }
    // A wrapped line continues the field it belongs to.
    if (field === "idea") card.idea += ` ${line}`;
    else if (field === "try") card.try += ` ${line}`;
    else if (field === "examples" && card.examples.length) {
      card.examples[card.examples.length - 1].quote += ` ${line}`;
    }
  }
  return cards;
}

export function loadCards(path = "content/cards.md"): Card[] {
  return parseCards(readFileSync(path, "utf8"));
}

export function formatCardsForPrompt(cards: Card[]): string {
  return cards
    .map((c) =>
      [
        `CARD ${c.n}: ${c.title} (${c.time})`,
        `Idea: ${c.idea}`,
        "Examples:",
        ...c.examples.map((e) => `- "${e.quote}"${e.time ? ` (${e.time})` : ""}`),
        `Try: ${c.try}`,
      ].join("\n"),
    )
    .join("\n\n");
}
