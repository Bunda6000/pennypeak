import type { ForwardingConfirmationResponse } from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { Expand } from '../../motion/Expand';
import { Swap } from '../../motion/Swap';

const button = 'min-h-11 rounded-xl px-4 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-emerald-700 text-white shadow-sm hover:bg-emerald-800`;
const quiet = `${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;
const chosen = `${button} border border-emerald-700 bg-emerald-50 text-emerald-800`;

/** How each mail provider forwards by itself. Yahoo sells that, so there it is one email at a time. */
const GUIDES: { id: string; name: string | null; steps: MessageKey[]; note?: MessageKey }[] = [
  { id: 'gmail', name: 'Gmail', steps: ['forward.gmail1', 'forward.gmail2', 'forward.gmail3'] },
  {
    id: 'outlook',
    name: 'Outlook',
    steps: ['forward.outlook1', 'forward.outlook2', 'forward.outlook3'],
  },
  {
    id: 'icloud',
    name: 'iCloud',
    steps: ['forward.icloud1', 'forward.icloud2', 'forward.icloud3'],
  },
  {
    id: 'yahoo',
    name: 'Yahoo',
    steps: ['forward.yahoo1', 'forward.yahoo2'],
    note: 'forward.yahooNote',
  },
  {
    id: 'other',
    name: null,
    steps: ['forward.other1', 'forward.other2'],
    note: 'forward.otherNote',
  },
];

const CopyIcon = (
  <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6">
    <rect x="7" y="7" width="9" height="9" rx="2" />
    <path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
  </svg>
);
const TickIcon = (
  <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="m4 10.5 4 4 8-9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function CopyButton({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className: string;
}) {
  const { t } = useT();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  const copied = state === 'copied';
  return (
    <>
      <button
        type="button"
        className={`${className} inline-flex items-center justify-center gap-2 ${copied ? 'pp-pulse' : ''}`}
        onClick={() => void copy()}
      >
        <Swap on={copied} from={CopyIcon} to={TickIcon} />
        <span aria-live="polite">{copied ? t('forward.copied') : label}</span>
      </button>
      {state === 'failed' && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {t('forward.copyFailed')}
        </p>
      )}
    </>
  );
}

/**
 * The person's own address for bills, which works with every mail provider: copy it, follow the
 * steps for your mail, and finish with the code or page the provider sends (docs/adr/065). Once
 * bills arrive it folds down to one line.
 */
export function ForwardingPanel({
  address,
  confirmation,
  inUse,
  busy,
  onRenew,
  onConfirmed,
}: {
  address: string;
  confirmation: ForwardingConfirmationResponse | null;
  inUse: boolean;
  busy: boolean;
  onRenew: () => void;
  /** The person finished at the provider: put the code or link away. */
  onConfirmed: (id: string) => void;
}) {
  const { t } = useT();
  const [guide, setGuide] = useState<string | null>(null);
  /** What the person chose; until then it is open only while there is something to set up. */
  const [opened, setOpened] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const canFold = inUse || confirmation !== null;
  const open = canFold ? (opened ?? false) : true;
  const shown = GUIDES.find((g) => g.id === guide);
  const [name, domain] = address.split('@');

  return (
    <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">{t('forward.title')}</h2>
        {canFold && (
          <button
            type="button"
            aria-expanded={open}
            className="-my-2 min-h-11 shrink-0 px-2 text-sm font-medium text-emerald-700 underline"
            onClick={() => setOpened(!open)}
          >
            {t(open ? 'forward.hide' : 'forward.show')}
          </button>
        )}
      </div>
      {inUse && !confirmation && !open && (
        <p className="mt-1 text-sm text-gray-600">{t('forward.on')}</p>
      )}

      {confirmation && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm font-medium text-gray-900">
            {t(confirmation.code ? 'forward.codeTitle' : 'forward.linkTitle', {
              provider: confirmation.provider,
            })}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {confirmation.code && (
              <>
                <span className="mr-auto font-display text-2xl font-bold tracking-wider">
                  {confirmation.code.replace(/(\d{3})(?=\d)/g, '$1 ')}
                </span>
                <CopyButton
                  text={confirmation.code}
                  label={t('forward.copyCode')}
                  className={quiet}
                />
              </>
            )}
            {confirmation.link && (
              <a
                href={confirmation.link}
                target="_blank"
                rel="noopener noreferrer"
                className={`${primary} inline-flex items-center`}
              >
                {t('forward.openLink', { provider: confirmation.provider })}
              </a>
            )}
            <button
              type="button"
              className={quiet}
              disabled={busy}
              onClick={() => onConfirmed(confirmation.id)}
            >
              {t('forward.done')}
            </button>
          </div>
        </div>
      )}

      <Expand open={open}>
        <p className="mt-1 text-sm text-gray-700">{t('forward.intro')}</p>
        <p className="mt-3 select-all break-words rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 font-medium text-gray-900">
          {name}
          <wbr />@{domain}
        </p>
        <CopyButton text={address} label={t('forward.copy')} className={`${primary} mt-2 w-full`} />

        <p id="forward-with" className="mt-4 text-sm font-medium text-gray-900">
          {t('forward.auto')}
        </p>
        <div role="group" aria-labelledby="forward-with" className="mt-2 flex flex-wrap gap-2">
          {GUIDES.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-expanded={guide === g.id}
              className={guide === g.id ? chosen : quiet}
              onClick={() => setGuide(guide === g.id ? null : g.id)}
            >
              {g.name ?? t('forward.other')}
            </button>
          ))}
        </div>
        {shown && (
          <Expand open>
            <ol className="mt-3 space-y-2">
              {shown.steps.map((step, i) => (
                <li key={step} className="flex gap-3 text-sm text-gray-800">
                  <span
                    aria-hidden="true"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-700"
                  >
                    {i + 1}
                  </span>
                  <span>{t(step)}</span>
                </li>
              ))}
            </ol>
            {shown.note && <p className="mt-2 text-sm text-gray-600">{t(shown.note)}</p>}
          </Expand>
        )}

        <p className="mt-4 text-sm text-gray-600">{t('forward.private')}</p>
        {asking ? (
          <div className="mt-2">
            <p className="text-sm text-gray-800">{t('forward.renewAsk')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={primary}
                disabled={busy}
                onClick={() => {
                  setAsking(false);
                  setOpened(true);
                  onRenew();
                }}
              >
                {t('forward.renewYes')}
              </button>
              <button type="button" className={quiet} onClick={() => setAsking(false)}>
                {t('mailbox.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="min-h-11 text-sm font-medium text-gray-700 underline"
            onClick={() => setAsking(true)}
          >
            {t('forward.renew')}
          </button>
        )}
      </Expand>
    </div>
  );
}
