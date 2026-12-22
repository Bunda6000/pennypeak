/**
 * Before a mail provider forwards to a new address, its owner has to confirm it, with a code or a
 * link that the provider sends to that address. These emails are about the set-up, not about a bill,
 * and the person needs what is in them.
 */
export interface ForwardingConfirmation {
  /** "Gmail", or the provider's domain. */
  provider: string;
  /** What to type in at the provider, when the email has a code. */
  code: string | null;
  /** The page to open at the provider, when there is no code. */
  link: string | null;
}

const GOOGLE = /@(?:mail\.)?google\.com$/i;
const FORWARD_WORDS =
  /forward|weiterleit|transfert|transférer|réexp[eé]d|препра|препрат|проследув/i;
const CONFIRM_WORDS = /confirm|verif|vérif|bestätig|überprüf|potvrd|потврд/i;
const CODE = /(?:code|код|kod)[^\d#]{0,30}#?(\d{4,12})\b/i;
const SECOND_LEVEL = new Set(['com', 'co', 'org', 'net', 'edu', 'gov', 'inf', 'ac']);

/** "mail.yahoo.com" to "yahoo.com", "x.telekom.com.mk" to "telekom.com.mk". */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().split('.').filter(Boolean);
  const twoPartEnding =
    parts.length > 2 &&
    parts[parts.length - 1]!.length === 2 &&
    SECOND_LEVEL.has(parts[parts.length - 2]!);
  return parts.slice(twoPartEnding ? -3 : -2).join('.');
}

/** The first https link in the email that stays on the sender's own site and is about confirming. */
function confirmLink(raw: string, site: string): string | null {
  const links = [...raw.matchAll(/https:\/\/[^\s"'<>\\]+/gi)]
    .map((m) => m[0].replace(/&amp;/g, '&').replace(/[).,;]+$/, ''))
    .filter((link) => {
      try {
        const url = new URL(link);
        return !url.username && !url.port && siteOf(url.hostname) === site && link.length <= 2000;
      } catch {
        return false;
      }
    });
  return links.find((link) => /confirm|verif|forward|activat|\/vf-/i.test(link)) ?? null;
}

/** What the person needs to finish the set-up, or null when this is some other email. */
export function readForwardingConfirmation(email: {
  /** The bare address. */
  from: string;
  subject: string;
  text: string;
  html?: string;
}): ForwardingConfirmation | null {
  const domain = email.from.split('@')[1] ?? '';
  if (!domain) return null;
  const about = `${email.subject}\n${email.text}`;
  const gmail = GOOGLE.test(email.from);
  // Gmail writes in the person's language, but this address sends nothing else.
  const certain = /^forwarding-noreply@google\.com$/i.test(email.from);
  if (!certain && !(FORWARD_WORDS.test(about) && CONFIRM_WORDS.test(about))) return null;
  if (gmail && !certain && !FORWARD_WORDS.test(email.subject)) return null;
  const code = (/#(\d{6,12})/.exec(email.subject) ?? CODE.exec(email.text))?.[1] ?? null;
  const site = siteOf(domain);
  const link = code ? null : confirmLink(`${email.text}\n${email.html ?? ''}`, site);
  if (!code && !link) return null;
  return { provider: gmail ? 'Gmail' : site, code, link };
}
