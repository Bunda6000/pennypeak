import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/translate';

const WAIT_MS = 6000;

interface Pending {
  id: string;
  message: string;
  commit: () => Promise<unknown> | void;
}

/**
 * Deletes that can be taken back: the row disappears at once, the real change is only sent after
 * a few seconds. Undo cancels it; leaving the page, or deleting something else, sends it right away.
 */
export function useUndoable() {
  const [pending, setPending] = useState<Pending | null>(null);
  const ref = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const current = ref.current;
    ref.current = null;
    setPending(null);
    if (current) void current.commit();
  }, []);

  const defer = useCallback(
    (next: Pending) => {
      flush();
      ref.current = next;
      setPending(next);
      timer.current = setTimeout(flush, WAIT_MS);
    },
    [flush],
  );

  const undo = useCallback(() => {
    clearTimeout(timer.current);
    ref.current = null;
    setPending(null);
  }, []);

  // Leaving the page sends what is still waiting.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      const current = ref.current;
      ref.current = null;
      if (current) void current.commit();
    },
    [],
  );

  return {
    hiddenId: pending?.id ?? null,
    defer,
    undo,
    toast: pending && <UndoToast message={pending.message} onUndo={undo} />,
  };
}

/** The dark bar at the bottom with what happened and an Undo button. */
export function UndoToast({ message, onUndo }: { message: string; onUndo: () => void }) {
  const { t } = useT();
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[104px] z-50 mx-auto flex max-w-md items-center rounded-2xl bg-gray-900 py-1.5 pl-4 pr-1.5 text-sm text-gray-50 shadow-lg lg:bottom-20"
    >
      <span className="mr-auto">{message}</span>
      <button
        type="button"
        onClick={onUndo}
        className="min-h-12 rounded-xl px-4 font-bold underline underline-offset-4"
      >
        {t('cat.undo')}
      </button>
    </div>
  );
}
