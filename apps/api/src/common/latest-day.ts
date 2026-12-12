const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The latest calendar day a person's phone can be on right now, as "YYYY-MM-DD". The server runs
 * on UTC, but a phone east of it (such as Skopje, UTC+1) is already on tomorrow's date for the
 * first hours of its day, so "today" from the phone can be a day ahead of the server's.
 */
export function latestDay(now: Date): string {
  return new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10);
}
