import type { WeeklyCheckResponse } from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useDataChanged } from '../../api/dataChanged';
import { lastAnswer } from '../../api/lastAnswer';
import { localDay } from '../../format';
import { useAuth } from '../auth/AuthContext';

/** Whether the person checks their balance weekly, and what the last week was (ADR-074). */
export function useWeeklyCheck(): WeeklyCheckResponse | null {
  const { authedGet } = useAuth();
  const path = `/weekly-check?today=${localDay()}`;
  const [check, setCheck] = useState(() => lastAnswer<WeeklyCheckResponse>(path));
  const [version, setVersion] = useState(0);
  useDataChanged(useCallback(() => setVersion((n) => n + 1), []));

  useEffect(() => {
    let active = true;
    authedGet<WeeklyCheckResponse>(path)
      .then((value) => active && setCheck(value))
      // An older server does not have it: Home then works as before.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet, path, version]);

  return check;
}
