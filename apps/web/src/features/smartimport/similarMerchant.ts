/**
 * The same word, or nearly: both at least five letters, at most two letters apart in length, and
 * the same up to their last letter or two ("tinex" and "tineks", "market" and "marketi").
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 2) return false;
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  return prefix >= 4 && prefix >= Math.min(a.length, b.length) - 1;
}

/**
 * How alike two merchant keys are, 0 when they are not the same shop. The words of the shorter key
 * must all appear in the longer one, starting with the same first word ("makpetrol" in "makpetrol ad", "tineks mt" in "tineks mt pr br"),
 * and at least one of them must be a real word (four letters or more), so "ad" or "mt" alone never
 * join two shops. The score is how many words matched; the exact same key is not "similar".
 */
export function similarity(a: string, b: string): number {
  if (a === b) return 0;
  const wa = a.split(' ').filter(Boolean);
  const wb = b.split(' ').filter(Boolean);
  if (wa.length === 0 || wb.length === 0) return 0;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  // The shop's own name comes first and the place after it, so the first words must agree: a
  // shared area ("novo lisice") must never join a fuel station and a grocery.
  if (!sameWord(short[0]!, long[0]!)) return 0;
  if (!short.every((w) => long.some((l) => sameWord(w, l)))) return 0;
  return short.some((w) => w.length >= 4) ? short.length : 0;
}

/** The most alike item of the list (the first among equals), or null when none is alike. */
export function mostSimilar<T>(
  key: string,
  items: Iterable<T>,
  keyOf: (item: T) => string,
): T | null {
  let best: T | null = null;
  let bestScore = 0;
  for (const item of items) {
    const score = similarity(key, keyOf(item));
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}
