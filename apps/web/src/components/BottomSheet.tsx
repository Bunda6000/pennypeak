import type { FormEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  /** The ids of the title and the line under it are `${id}-title` and `${id}-hint`. */
  id: string;
  title: string;
  hint?: string;
  problem?: string | null;
  busy?: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
}

/** A question that comes up from the bottom, within reach of a thumb. */
export function BottomSheet({
  id,
  title,
  hint,
  problem,
  busy = false,
  onClose,
  onSubmit,
  children,
}: Props) {
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
      onClick={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        noValidate
        onSubmit={onSubmit}
        onKeyDown={(event) => event.key === 'Escape' && !busy && onClose()}
        className="max-h-full w-full max-w-md overflow-auto rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] text-gray-900 shadow-2xl"
      >
        <h2 id={`${id}-title`} className="font-display text-lg font-semibold">
          {title}
        </h2>
        {hint && (
          <p id={`${id}-hint`} className="mt-1 text-sm text-gray-600">
            {hint}
          </p>
        )}
        {children}
        {problem && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {problem}
          </p>
        )}
      </form>
    </div>,
    document.body,
  );
}
