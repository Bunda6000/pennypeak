/**
 * The person's own day, "YYYY-MM-DD". A day the device sends is used when it is within a day of
 * the server's, so a phone far from UTC gets its own day and a wrong or made-up date changes
 * nothing.
 */
export function deviceDay(now: Date, today?: string): string {
  const own = now.toISOString().slice(0, 10);
  if (!today || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return own;
  const asked = new Date(`${today}T12:00:00Z`);
  if (Number.isNaN(asked.getTime()) || asked.toISOString().slice(0, 10) !== today) return own;
  return Math.abs(asked.getTime() - now.getTime()) <= 36 * 3_600_000 ? today : own;
}
