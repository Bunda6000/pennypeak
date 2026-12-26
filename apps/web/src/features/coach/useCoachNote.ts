import type {
  CoachNoteEnvelope,
  CoachNoteResponse,
  SpendingKnownResponse,
} from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useDataChanged } from '../../api/dataChanged';
import { useAuth } from '../auth/AuthContext';
import { hideNoteForToday, isNoteHidden, todayKey } from './noteStorage';

/**
 * Today's coach note. It is a nicety, so a failed load simply shows nothing, and "Not now" hides
 * it for the rest of the day on this device.
 */
export function useCoachNote(enabled = true) {
  const { authedGet } = useAuth();
  const [note, setNote] = useState<CoachNoteResponse | null>(null);
  const [waiting, setWaiting] = useState<SpendingKnownResponse | null>(null);
  const [version, setVersion] = useState(0);
  useDataChanged(useCallback(() => setVersion((n) => n + 1), []));
  const [hidden, setHidden] = useState(() => isNoteHidden());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    authedGet<CoachNoteEnvelope>(`/coach/note?today=${todayKey()}`)
      .then((response) => {
        if (!active) return;
        setNote(response.note);
        setWaiting(response.waiting ?? null);
      })
      .catch(() => {
        if (!active) return;
        setNote(null);
        setWaiting(null);
      });
    return () => {
      active = false;
    };
  }, [authedGet, enabled, version]);

  const hide = useCallback(() => {
    hideNoteForToday();
    setHidden(true);
  }, []);

  return { note, waiting, hidden, hide };
}
