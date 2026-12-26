import { useState } from 'react';
import { Switch } from '../../components/Switch';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';

/** Turn AI reading of bill emails on or off. It follows the account, not the device. */
export function EmailAiSetting() {
  const { state, changeAiEmailBills } = useAuth();
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (state.status !== 'authenticated') return null;

  async function change(on: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      await changeAiEmailBills(on);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <Switch
        label={t('set.aiMail.label')}
        hint={t('set.aiMail.hint')}
        on={Boolean(state.user.aiEmailBills)}
        disabled={busy}
        onChange={(on) => void change(on)}
      />
      {failed && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {t('set.currencyFailed')}
        </p>
      )}
    </div>
  );
}
