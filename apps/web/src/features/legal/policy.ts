/**
 * Facts the privacy policy and the deletion page need that only the owner can give. Every value in
 * square brackets must be filled in before the app goes to Google Play: Google checks that the
 * developer name matches the store listing and that the contact address works. The developer name
 * must match the name on the Play Console account.
 */
export const POLICY = {
  /** The person or company responsible for the data (the "controller"), with country. */
  owner: 'Filip Bundovski',
  /** Where the owner is based, e.g. "North Macedonia". */
  country: 'North Macedonia',
  /** The developer name exactly as it shows on the Google Play store listing. */
  developerName: 'Mijak Forge',
  /** Where people send privacy questions and deletion requests. */
  contactEmail: 'contact@mijakforge.com',
  /** The web address of the app. */
  appUrl: 'https://pennypeak.mijakforge.com',
  /** Shown at the top of the policy. Change it whenever the policy changes. */
  lastUpdated: '14 December 2026',
} as const;
