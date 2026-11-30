/**
 * B-132: a threshold's words beside the legend's colour bar, when they do not
 * fit the line.
 *
 * The bar prints each threshold on two lines: what it is (bold) and how far
 * it reaches (dim). The first is as long as its language makes it, and the
 * drawing clips what runs past its edge. When the legend measures a first
 * line too long, the last clause of it (after the last « · ») is printed at
 * the head of the second: the same words in the same order, none dropped and
 * none added, the line broken at a clause instead of cut inside a word.
 */

/** The separator the map's words are joined with. */
const CLAUSE = ' · ';

/** The two lines with the label's last clause moved down to the detail's
 *  line; unchanged when the label has no clause to move. */
export function foldMarkWords(label: string, detail: string): { label: string; detail: string } {
  const at = label.lastIndexOf(CLAUSE);
  if (at <= 0) return { label, detail };
  return {
    label: label.slice(0, at),
    detail: `${label.slice(at + CLAUSE.length)}${CLAUSE}${detail}`,
  };
}
