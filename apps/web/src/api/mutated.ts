import type { MessageKey } from '../i18n/messages';

export const MUTATED_EVENT = 'pennypeak:mutated';

export interface MutatedDetail {
  message: MessageKey;
}

/** Changes that have their own confirmation or are not really "saving" anything. */
const SILENT = [
  /^\/bills\/sync$/,
  /^\/forecast\/scenario$/,
  /^\/coach\//,
  /^\/smart-import\//,
  /^\/transactions$/,
  /^\/me\/logout-all$/,
  /^\/inbox\/[^/]+\/read-with-ai$/,
];

/** Tells the app a change went through, so a confirmation can be shown. */
export function announceMutation(method: string, path: string): void {
  const bare = path.split('?')[0] ?? path;
  if (SILENT.some((pattern) => pattern.test(bare))) return;
  let message: MessageKey = 'toast.saved';
  if (method === 'DELETE') message = 'toast.deleted';
  else if (/\/pay$/.test(bare)) message = 'toast.paid';
  window.dispatchEvent(new CustomEvent<MutatedDetail>(MUTATED_EVENT, { detail: { message } }));
}
