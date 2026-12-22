import type { BillResponse } from '@pennypeak/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { announceDataChanged } from '../../api/dataChanged';
import { errorText } from '../../api/errorMessage';
import { showToast } from '../../components/toast';
import { useT } from '../../i18n/translate';
import { motionAllowed } from '../../motion/motion';
import { useAuth } from '../auth/AuthContext';
import type { PaymentValues } from './BillPayForm';

/** How long a paid row stays, so the check mark is seen, and how long it takes to fold away. */
const LINGER_MS = 850;
const FOLD_MS = 240;

export type PayState = 'paid' | 'leaving';

interface Options {
  /** The payment went through; numbers elsewhere on the screen can be asked for again. */
  onPaid?: () => void;
  /** The row has gone; the list can be loaded again. */
  onSettled: () => void;
  /** Handles an error itself (true), instead of the message in `problem`. */
  onError?: (error: unknown) => boolean;
}

/**
 * Marks a bill as paid the moment it is tapped and sends it in the background. If the server says
 * no, the row goes back to unpaid with the reason. The message at the bottom offers Undo.
 */
export function useInstantPay({ onPaid, onSettled, onError }: Options) {
  const { authedSend } = useAuth();
  const { t } = useT();
  const [states, setStates] = useState<ReadonlyMap<string, PayState>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(new Set<string>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const mark = useCallback((id: string, state: PayState | null) => {
    setStates((current) => {
      const next = new Map(current);
      if (state) next.set(id, state);
      else next.delete(id);
      return next;
    });
  }, []);

  /** False when it was refused. */
  const pay = useCallback(
    async (bill: BillResponse, values?: PaymentValues): Promise<boolean> => {
      if (busy.current.has(bill.id)) return true;
      busy.current.add(bill.id);
      setProblem(null);
      mark(bill.id, 'paid');
      try {
        // Without values the day is today and the amount what the bill costs now.
        await authedSend('POST', `/bills/${bill.id}/pay`, values ?? {});
      } catch (error) {
        busy.current.delete(bill.id);
        mark(bill.id, null);
        if (!onError?.(error)) setProblem(errorText(error, t, 'goals.problem'));
        return false;
      }
      onPaid?.();
      showToast({
        text: t('bills.paidToast', { name: bill.obligationName }),
        undo: async () => {
          try {
            await authedSend('POST', `/bills/${bill.id}/undo-payment`, {});
          } catch (error) {
            setProblem(errorText(error, t, 'goals.problem'));
          }
          busy.current.delete(bill.id);
          mark(bill.id, null);
          announceDataChanged();
        },
      });
      const moves = motionAllowed();
      timers.current.push(
        setTimeout(() => mark(bill.id, 'leaving'), moves ? LINGER_MS : 0),
        setTimeout(onSettled, moves ? LINGER_MS + FOLD_MS : 0),
      );
      return true;
    },
    [authedSend, mark, onError, onPaid, onSettled, t],
  );

  return { states, problem, pay };
}
