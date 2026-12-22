import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { QuickExpense, useQuickExpenseReady } from '../features/spending/QuickExpense';
import type { MessageKey } from '../i18n/messages';
import { useT } from '../i18n/translate';
import { rubberBand, usePresence } from '../motion/motion';

const CLOSED_PX = 62;
/** Pulled down this far, the panel closes. */
const CLOSE_AT = 90;

const icon = (path: string) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinejoin="round"
    strokeLinecap="round"
    aria-hidden="true"
    className="shrink-0 text-emerald-700"
  >
    <path d={path} />
  </svg>
);

const option =
  'flex min-h-[72px] w-full items-center gap-4 rounded-xl px-2 text-left hover:bg-gray-100';

function OptionText({ title, hint }: { title: MessageKey; hint: MessageKey }) {
  const { t } = useT();
  return (
    <span>
      <span className="block font-semibold text-gray-900">{t(title)}</span>
      <span className="block text-sm text-gray-600">{t(hint)}</span>
    </span>
  );
}

type View = 'closed' | 'menu' | 'form';

/**
 * The one way to add something, on every screen: it sits in the middle of the phone's bottom bar
 * (bottom right on wide screens) and grows into its own menu, then into the expense form.
 */
export function AddButton() {
  const { t } = useT();
  const [view, setView] = useState<View>('closed');
  const [height, setHeight] = useState(CLOSED_PX);
  const [pull, setPull] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pullStart = useRef<number | null>(null);
  const open = view !== 'closed';
  const veil = usePresence(open);
  const getReady = useQuickExpenseReady();

  const close = useCallback(() => {
    setView('closed');
    setPull(null);
    trigger.current?.focus({ preventScroll: true });
  }, []);

  // The panel is as tall as what it holds, also when the form shows more fields.
  useEffect(() => {
    const element = content.current;
    if (!open || !element || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setHeight(element.offsetHeight));
    watch.observe(element);
    return () => watch.disconnect();
  }, [open, view]);

  useEffect(() => {
    if (!open) return;
    if (view === 'menu') content.current?.querySelector<HTMLElement>('[data-first]')?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, view, close]);

  function onPull(event: React.PointerEvent) {
    if (pullStart.current === null) return;
    const distance = event.clientY - pullStart.current;
    // Down follows the finger; up there is nothing more to open, so it only stretches.
    setPull(distance > 0 ? distance : rubberBand(distance, 40));
  }
  function onRelease() {
    if (pullStart.current === null) return;
    pullStart.current = null;
    if ((pull ?? 0) > CLOSE_AT) close();
    else setPull(null);
  }

  let panel: ReactNode = null;
  if (open) {
    panel = (
      <div ref={content} key={view} className="pp-add-panel px-4 pb-4">
        <button
          type="button"
          aria-label={t('nav.closeMenu')}
          onClick={() => (pull ?? 0) === 0 && close()}
          onPointerDown={(event) => {
            pullStart.current = event.clientY;
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={onPull}
          onPointerUp={onRelease}
          onPointerCancel={onRelease}
          className="mx-auto flex h-11 w-24 touch-none items-center justify-center"
        >
          <span aria-hidden="true" className="h-1.5 w-11 rounded-full bg-gray-400" />
        </button>
        {view === 'menu' ? (
          <div className="divide-y divide-gray-200">
            <button type="button" data-first onClick={() => setView('form')} className={option}>
              {icon('M4 20h16M6 16L16 6l3 3L9 19H6z')}
              <OptionText title="add.type" hint="add.typeHint" />
            </button>
            <Link to="/bills/scan" onClick={() => setView('closed')} className={option}>
              {icon('M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z')}
              <OptionText title="bills.add.scan" hint="add.scanHint" />
            </Link>
            <Link to="/bills/import" onClick={() => setView('closed')} className={option}>
              {icon('M12 16V4M7 9l5-5 5 5M4 20h16')}
              <OptionText title="bills.add.import" hint="add.importHint" />
            </Link>
          </div>
        ) : (
          <QuickExpense
            onSaved={() => {
              close();
              setSaved(true);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <>
      {veil.present && (
        <div
          aria-hidden="true"
          data-closing={veil.closing}
          onClick={close}
          className="pp-veil z-40"
        />
      )}
      <div
        role={open ? 'dialog' : undefined}
        aria-label={open ? t('add.title') : undefined}
        data-open={open}
        data-dragging={pull !== null}
        onAnimationEnd={(event) => event.target === event.currentTarget && setSaved(false)}
        style={{
          height: open ? height : CLOSED_PX,
          translate: `${'var(--pp-add-x)'} ${pull ?? 0}px`,
        }}
        className={`pp-add pp-fab fixed left-1/2 overflow-x-hidden shadow-lg [--pp-add-x:-50%] lg:right-8 lg:left-auto lg:[--pp-add-x:0px] ${
          open ? 'z-50 overflow-y-auto border border-gray-200 bg-white' : 'z-20 bg-emerald-700'
        } ${saved ? 'pp-pulse' : ''}`}
      >
        <button
          ref={trigger}
          type="button"
          aria-label={t('add.open')}
          aria-expanded={open}
          tabIndex={open ? -1 : undefined}
          aria-hidden={open || undefined}
          onClick={() => {
            getReady();
            setView('menu');
          }}
          className={open ? 'hidden' : 'flex size-full items-center justify-center text-white'}
        >
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 4v16M4 12h16" />
          </svg>
        </button>
        {panel}
      </div>
    </>
  );
}
