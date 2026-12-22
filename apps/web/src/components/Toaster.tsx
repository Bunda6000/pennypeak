import { useEffect, useState } from 'react';
import { MUTATED_EVENT, type MutatedDetail } from '../api/mutated';
import { useT } from '../i18n/translate';
import { TOAST_EVENT, type ToastDetail } from './toast';

const SHOW_MS = 3000;
/** Long enough to read the message, notice a mistake and reach the button. */
const UNDO_MS = 6000;

/** A short confirmation ("Saved", "Rent marked as paid") after a change, with Undo when there is one. */
export function Toaster() {
  const { t } = useT();
  const [toast, setToast] = useState<ToastDetail | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function show(detail: ToastDetail) {
      // A tiny buzz on phones that support it, so a save is felt as well as seen.
      if (typeof navigator.vibrate === 'function') navigator.vibrate(12);
      setToast(detail);
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), detail.undo ? UNDO_MS : SHOW_MS);
    }
    const onMutated = (event: Event) =>
      show({ text: t((event as CustomEvent<MutatedDetail>).detail.message) });
    const onToast = (event: Event) => show((event as CustomEvent<ToastDetail>).detail);
    window.addEventListener(MUTATED_EVENT, onMutated);
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(MUTATED_EVENT, onMutated);
      window.removeEventListener(TOAST_EVENT, onToast);
      clearTimeout(timer);
    };
  }, [t]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[104px] z-30 flex justify-center px-4 lg:bottom-6 lg:pl-60"
    >
      {toast && (
        <div
          data-testid="toast"
          className="pointer-events-auto flex max-w-md items-center rounded-2xl bg-gray-900 pl-4 text-sm text-gray-50 shadow-lg"
        >
          <p className="py-2.5 pr-4">{toast.text}</p>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                setToast(null);
                void toast.undo?.();
              }}
              className="min-h-12 px-4 font-bold underline underline-offset-4"
            >
              {t('cat.undo')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
