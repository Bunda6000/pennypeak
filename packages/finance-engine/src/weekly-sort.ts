/** Sorting a week's spending into categories (ADR-076). Amounts are in hundredths. */

export interface SplitPart {
  categoryId: string;
  amountMinor: number;
}

/** What the person said a category was, and what was already known of it at that moment. */
export interface SortedPart extends SplitPart {
  knownMinor: number;
}

/** After this many weeks kept as suggested, the split is asked for without amounts. */
export const KEPT_WEEKS = 4;

/** What one tap on + or − changes: a round amount, at most about 30 taps for the whole week. */
export function splitStep(totalMinor: number): number {
  const units = Math.max(1, totalMinor / 100 / 30);
  const power = 10 ** Math.floor(Math.log10(units));
  const nice = [1, 2, 5, 10].find((n) => n * power >= units - 1e-9)!;
  return nice * power * 100;
}

/** The last split, with the same shares, for this week's total. What is left stays not sorted. */
export function suggestSplit(
  last: readonly SplitPart[],
  lastTotalMinor: number,
  totalMinor: number,
): SplitPart[] {
  if (lastTotalMinor <= 0 || totalMinor <= 0) return [];
  const step = splitStep(totalMinor);
  const parts = last.map(({ categoryId, amountMinor }) => ({
    categoryId,
    amountMinor: Math.round(((amountMinor / lastTotalMinor) * totalMinor) / step) * step,
  }));
  // Rounding up can go past the total; the biggest part gives that back.
  let over = parts.reduce((sum, p) => sum + p.amountMinor, 0) - totalMinor;
  while (over > 0) {
    const biggest = parts.reduce((a, b) => (b.amountMinor > a.amountMinor ? b : a));
    biggest.amountMinor = Math.max(0, biggest.amountMinor - step);
    over -= step;
  }
  return parts;
}

/** A start for the first time: equal parts, and one part that stays not sorted. */
export function evenSplit(categoryIds: readonly string[], totalMinor: number): SplitPart[] {
  const step = splitStep(totalMinor);
  const each = Math.floor(totalMinor / (categoryIds.length + 1) / step) * step;
  return categoryIds.map((categoryId) => ({ categoryId, amountMinor: each }));
}

/**
 * The split after more became known. A receipt takes its part out of its own category first, then
 * out of what is not sorted; only when that is used up do the other categories shrink.
 */
export function splitNow(
  parts: readonly SortedPart[],
  knownNow: ReadonlyMap<string, number>,
  totalMinor: number,
): SplitPart[] {
  const byCategory = new Map<string, SortedPart>();
  for (const part of parts) {
    const before = byCategory.get(part.categoryId);
    byCategory.set(part.categoryId, {
      categoryId: part.categoryId,
      amountMinor: part.amountMinor + (before?.amountMinor ?? 0),
      knownMinor: part.knownMinor + (before?.knownMinor ?? 0),
    });
  }
  const left = [...byCategory.values()].map((p) => ({
    categoryId: p.categoryId,
    amountMinor: Math.max(
      0,
      p.amountMinor - Math.max(0, (knownNow.get(p.categoryId) ?? 0) - p.knownMinor),
    ),
  }));
  const sum = left.reduce((total, p) => total + p.amountMinor, 0);
  const scale = sum > totalMinor ? Math.max(0, totalMinor) / sum : 1;
  return left
    .map((p) => ({ ...p, amountMinor: Math.floor(p.amountMinor * scale) }))
    .filter((p) => p.amountMinor > 0);
}
