/**
 * An email that a person forwarded by hand comes from the person, not from the company that billed
 * them. The company, its subject and its text are inside, under a header the mail app adds:
 * "Forwarded message", then From, Date, Subject and To. This finds that first email again.
 */

/** Subjects of forwarded mail: "Fwd:", "FW:", and what other languages use. */
const PREFIX = /^\s*(?:(?:fwd?|wg|tr|пр|прп|пропр|препр|проследено)\s*:\s*)+/i;
/** The line Gmail, Yahoo and Apple Mail put above the first email. */
const MARKER =
  /-{3,}\s*(?:forwarded message|original message|проследена порака|препратена порака|weitergeleitete nachricht|ursprüngliche nachricht|message transféré|message d'origine)\s*-{3,}|begin forwarded message:|anfang der weitergeleiteten nachricht:|début du message réexpédié\s*:/i;
const FROM = /(?:^|\n)[>*\s]*(?:from|од|von|de)\s*:\s*/gi;
const SUBJECT = /(?:^|\n)[>*\s]*(?:subject|наслов|предмет|betreff|objet)\s*:[*\s]*([^\n]{1,300})/i;
const ADDRESS = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;
/** How far below "From:" its address and the other header lines may be. */
const HEADER_LENGTH = 1500;

export interface PlainEmail {
  from: string;
  subject: string;
  text: string;
}

/** The email inside a forwarded one, or the same email when it was not forwarded by hand. */
export function unwrapForwarded(email: PlainEmail): PlainEmail {
  const marker = MARKER.exec(email.text);
  if (!marker && !PREFIX.test(email.subject)) return email;
  const start = marker ? marker.index + marker[0].length : 0;
  const rest = email.text.slice(start);
  for (const match of rest.matchAll(FROM)) {
    const header = rest.slice(match.index + match[0].length).slice(0, HEADER_LENGTH);
    // The address is next to the name: not further than the lines a name can take.
    const from = ADDRESS.exec(header.slice(0, 250))?.[0];
    if (!from) continue;
    const subject = SUBJECT.exec(header)?.[1]?.trim();
    return {
      from,
      subject: (subject || email.subject).replace(PREFIX, '').trim(),
      text: rest.slice(match.index).trim(),
    };
  }
  return { ...email, subject: email.subject.replace(PREFIX, '').trim() };
}
