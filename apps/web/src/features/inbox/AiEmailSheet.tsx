import { useEffect, useId, useRef } from 'react';
import { useT } from '../../i18n/translate';

const POINTS = ['aiMail.point1', 'aiMail.point2', 'aiMail.point3', 'aiMail.point4'] as const;

/** Asked before the first bill email goes to AI: what is sent, to whom, and what is not. */
export function AiEmailSheet({
  busy,
  onAnswer,
}: {
  busy: boolean;
  onAnswer: (agreed: boolean) => void;
}) {
  const { t } = useT();
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => event.key === 'Escape' && !busy && onAnswer(false)}
        className="max-h-full w-full max-w-md overflow-auto rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl"
      >
        <h2
          id={titleId}
          ref={title}
          tabIndex={-1}
          className="font-display text-lg font-semibold outline-none"
        >
          {t('aiMail.title')}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-gray-700">
          {POINTS.map((point) => (
            <li key={point}>{t(point)}</li>
          ))}
        </ul>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={busy}
            className="min-h-11 flex-1 rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
            onClick={() => onAnswer(true)}
          >
            {t('scan.ai.turnOn')}
          </button>
          <button
            type="button"
            disabled={busy}
            className="min-h-11 flex-1 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 disabled:opacity-50"
            onClick={() => onAnswer(false)}
          >
            {t('scan.ai.notNow')}
          </button>
        </div>
        <p className="mt-3 text-xs text-gray-600">{t('scan.ai.settingsNote')}</p>
      </div>
    </div>
  );
}
