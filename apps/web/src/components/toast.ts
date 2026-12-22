export const TOAST_EVENT = 'pennypeak:toast';

export interface ToastDetail {
  /** Already in the person's language. */
  text: string;
  /** Takes the change back. The message then stays a little longer. */
  undo?: () => void | Promise<void>;
}

/** Shows a short message at the bottom of the screen, with Undo when the change can be taken back. */
export function showToast(detail: ToastDetail): void {
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail }));
}
