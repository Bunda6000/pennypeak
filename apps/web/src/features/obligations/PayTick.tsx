import { useT } from '../../i18n/translate';
import { Swap } from '../../motion/Swap';

const icon = (path: string) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={path} />
  </svg>
);

interface PayTickProps {
  /** The bill's name. */
  name: string;
  paid: boolean;
  disabled?: boolean;
  onPay: () => void;
}

/** The round button on a bill: one tap pays it. The note turns into a check and pulses once. */
export function PayTick({ name, paid, disabled = false, onPay }: PayTickProps) {
  const { t } = useT();
  return (
    <button
      type="button"
      aria-label={t('att.markPaid', { name })}
      title={t('att.paid')}
      disabled={disabled || paid}
      onClick={onPay}
      className={`flex size-[52px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-emerald-700 ${
        paid
          ? 'pp-pulse bg-emerald-700 text-white'
          : 'text-emerald-700 hover:bg-emerald-50 disabled:opacity-40'
      }`}
    >
      <Swap
        on={paid}
        from={icon('M3 7h18v10H3zM12 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM6 12h.01M18 12h.01')}
        to={icon('M5 12l5 5L20 7')}
      />
    </button>
  );
}
