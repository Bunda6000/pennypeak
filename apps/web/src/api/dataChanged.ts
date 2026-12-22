import { useEffect } from 'react';

const DATA_CHANGED = 'pennypeak:data-changed';

/** Tells the open screen that money was added or changed from somewhere else (the add button, an Undo). */
export function announceDataChanged(): void {
  window.dispatchEvent(new Event(DATA_CHANGED));
}

/** Runs `reload` after such a change. Pass a stable function. */
export function useDataChanged(reload: () => void): void {
  useEffect(() => {
    window.addEventListener(DATA_CHANGED, reload);
    return () => window.removeEventListener(DATA_CHANGED, reload);
  }, [reload]);
}
