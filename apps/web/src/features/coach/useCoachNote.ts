import type { CoachNoteEnvelope } from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useDataChanged } from '../../api/dataChanged';
import { useAuth } from '../auth/AuthContext';
import { hideNoteForToday, isNoteHidden, todayKey } from './noteStorage';

const NOTHING: CoachNoteEnvelope = {
  note: null,
  waiting: null,
  category: null,
  calm: null,
  leftMinor: null,
};

/**
 * Today's coach note. It is a nicety, so a failed load simply shows nothing, and "Not now" hides
 * it for the rest of the day on this device.
 */
export function useCoachNote(enabled = true) {
  const { authedGet } = useAuth();
  const [today, setToday] = useState(NOTHING);
  const [version, setVersion] = useState(0);
  useDataChanged(useCallback(() => setVersion((n) => n + 1), []));
  const [hidden, setHidden] = useState(() => isNoteHidden());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    authedGet<CoachNoteEnvelope>(`/coach/note?today=${todayKey()}`)
      .then((response) => active && setToday({ ...NOTHING, ...response }))
      .catch(() => active && setToday(NOTHING));
    return () => {
      active = false;
    };
  }, [authedGet, enabled, version]);

  const hide = useCallback(() => {
    hideNoteForToday();
    setHidden(true);
  }, []);

  return { ...today, hidden, hide };
}
