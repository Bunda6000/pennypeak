import type { AiStatusResponse } from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { EmailAiSetting } from './EmailAiSetting';
import { readBillAiChoice, writeBillAiChoice } from '../smartimport/billAi';

/** Turn AI help with unclear receipts on or off; shown only when the API offers it. */
export function BillAiSetting() {
  const { authedGet } = useAuth();
  const { t } = useT();
  const [available, setAvailable] = useState(false);
  const [on, setOn] = useState(() => readBillAiChoice() === 'on');

  useEffect(() => {
    let active = true;
    authedGet<AiStatusResponse>('/smart-import/ai-status')
      .then((status) => active && setAvailable(status.available))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authedGet]);

  if (!available) return null;
  return (
    <section aria-labelledby="ai-bill-title" className="mt-6">
      <h2 id="ai-bill-title" className="font-display text-xl font-semibold text-gray-900">
        {t('set.aiBill.title')}
      </h2>
      <label className="mt-2 flex min-h-11 items-center gap-3 text-sm text-gray-900">
        <input
          type="checkbox"
          className="size-5"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            writeBillAiChoice(e.target.checked ? 'on' : 'off');
          }}
        />
        {t('set.aiBill.label')}
      </label>
      <p className="text-sm text-gray-600">{t('set.aiBill.hint')}</p>
      <EmailAiSetting />
    </section>
  );
}
