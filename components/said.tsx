import { noDashes, quoteParts } from "@/lib/ui/plain-text";

/** The model's words, without long dashes, with the student's own quoted words set apart. */
export function Said({ text }: { text: string }) {
  return (
    <>
      {quoteParts(noDashes(text)).map((p, i) =>
        p.quoted ? (
          <q key={i} className="font-semibold">
            {p.text}
          </q>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
