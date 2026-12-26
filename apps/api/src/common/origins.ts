/**
 * The addresses the app is served from. The first one is used in links the app sends by email; the
 * second still works for people who saved it.
 */
const PRODUCTION_WEB_ORIGINS = ['https://pennypeak.mijakforge.com', 'https://pennypeak.vercel.app'];

/**
 * WEB_ORIGIN may list several comma-separated origins (e.g. two web domains). In production the
 * PennyPeak addresses are always allowed, first, even if WEB_ORIGIN lists only an old one:
 * a missing origin makes every login renewal fail with 403 and logs users out on every visit.
 */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const listed = (env.WEB_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (env.NODE_ENV !== 'production') return listed;
  return [...new Set([...PRODUCTION_WEB_ORIGINS, ...listed])];
}
