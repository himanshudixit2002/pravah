/**
 * Public reviews never show who wrote them in full: "Priya Mehta" becomes "Priya M.", a single name
 * stays as it is, and an unknown or deleted account becomes `null` (the UI shows a translated
 * "A customer"). `app.reviews_mask_name` applies the same rules in SQL for the anonymous read path;
 * the parity cases in `author-name.test.ts` and `supabase/tests/reviews.sql` keep them in step.
 *
 * Only ASCII whitespace separates words and only ASCII letters are capitalised, because those are
 * the rules both JavaScript and Postgres apply identically whatever the database locale.
 */
export function maskAuthorName(displayName: string | null | undefined): string | null {
  if (displayName === null || displayName === undefined) return null;
  const words = displayName.split(/[ \t\n\r\f\v]+/).filter((word) => word.length > 0);
  const first = words[0];
  if (first === undefined) return null;
  const given = capitalizeAscii(first);
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  if (last === undefined) return given;
  return `${given} ${capitalizeAscii(firstCharacter(last))}.`;
}

/** First Unicode code point (Postgres `left(text, 1)` counts code points too). */
function firstCharacter(word: string): string {
  for (const ch of word) return ch;
  return '';
}

function capitalizeAscii(word: string): string {
  const head = firstCharacter(word);
  if (!/^[a-z]$/.test(head)) return word;
  return head.toUpperCase() + word.slice(head.length);
}
