import type {
  MailboxProvider,
  MailboxResponse,
  MailboxStartResponse,
  MailboxSyncResponse,
} from '@pennypeak/shared';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';

const button = 'min-h-11 rounded-xl px-4 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-emerald-700 text-white shadow-sm hover:bg-emerald-800`;
const quiet = `${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;

/**
 * Connect a mailbox so bill emails arrive by themselves. The person approves read access on the
 * provider's own page; PennyPeak keeps what it reads (amounts, dates, invoice number), not the email.
 * Shown only when the server has a provider set up.
 */
export function MailboxPanel({ onChanged }: { onChanged: () => void }) {
  const { authedGet, authedSend } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<MailboxResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState<30 | 90>(30);
  const [asking, setAsking] = useState(false);
  const [purge, setPurge] = useState(false);
  const returned = params.get('mailbox');
  // The provider sent the person back with ?mailbox=connected or failed: say so once.
  const [note, setNote] = useState<string | null>(() =>
    returned
      ? t(returned === 'connected' ? 'mailbox.justConnected' : 'mailbox.connectFailed')
      : null,
  );

  const reload = useCallback(
    () =>
      authedGet<MailboxResponse>('/mailbox')
        .then(setState)
        .catch(() => setState(null)),
    [authedGet],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!returned) return;
    setParams(
      (now) => {
        now.delete('mailbox');
        return now;
      },
      { replace: true },
    );
    if (returned === 'connected') onChanged();
    // Runs once for the value the provider sent back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returned]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch {
      setNote(t('mailbox.failed'));
    } finally {
      setBusy(false);
    }
  }

  const connect = (provider: MailboxProvider) =>
    run(async () => {
      const { url } = await authedSend<MailboxStartResponse>(
        'POST',
        `/mailbox/${provider}/start?days=${days}`,
        {},
      );
      window.location.assign(url);
    });

  const checkNow = () =>
    run(async () => {
      const result = await authedSend<MailboxSyncResponse>('POST', '/mailbox/sync', {});
      setNote(t('mailbox.checked', { count: result.added }));
      await reload();
      onChanged();
    });

  const setStatus = (status: 'active' | 'paused') =>
    run(async () => setState(await authedSend<MailboxResponse>('PATCH', '/mailbox', { status })));

  const disconnect = () =>
    run(async () => {
      setState(await authedSend<MailboxResponse>('DELETE', '/mailbox', { purge }));
      setAsking(false);
      setPurge(false);
      onChanged();
    });

  const noteLine = note && (
    <p role="status" className="mt-2 text-sm text-gray-800">
      {note}
    </p>
  );

  if (!state) return noteLine ? <div className="mt-4">{noteLine}</div> : null;
  const { connection } = state;

  if (!connection) {
    if (state.available.length === 0) return noteLine;
    return (
      <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="font-display text-base font-semibold">{t('mailbox.title')}</h2>
        <p className="mt-1 text-sm text-gray-700">{t('mailbox.intro')}</p>
        <p className="mt-2 text-sm text-gray-700">{t('mailbox.reads')}</p>
        <p className="mt-1 text-sm text-gray-700">{t('mailbox.never')}</p>
        <fieldset className="mt-3">
          <legend className="text-sm text-gray-700">{t('mailbox.lookback')}</legend>
          {([30, 90] as const).map((value) => (
            <label key={value} className="mr-4 inline-flex min-h-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name="mailbox-days"
                checked={days === value}
                onChange={() => setDays(value)}
              />
              {t(value === 30 ? 'mailbox.days30' : 'mailbox.days90')}
            </label>
          ))}
        </fieldset>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {state.available.map((provider) => (
            <button
              key={provider}
              type="button"
              className={primary}
              disabled={busy}
              onClick={() => connect(provider)}
            >
              {t(provider === 'gmail' ? 'mailbox.connectGmail' : 'mailbox.connectOutlook')}
            </button>
          ))}
        </div>
        {noteLine}
      </div>
    );
  }

  const expired = connection.status === 'expired';
  return (
    <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <h2 className="font-display text-base font-semibold">
        {t('mailbox.connected', { email: connection.email })}
      </h2>
      <p className="mt-1 text-sm text-gray-600">
        {connection.lastSyncedAt
          ? t('mailbox.lastChecked', { when: new Date(connection.lastSyncedAt).toLocaleString() })
          : t('mailbox.neverChecked')}
        {connection.status === 'paused' && ` · ${t('mailbox.paused')}`}
      </p>
      {expired && <p className="mt-2 text-sm text-amber-700">{t('mailbox.expired')}</p>}

      {asking ? (
        <div className="mt-3">
          <p className="text-sm text-gray-800">{t('mailbox.disconnectAsk')}</p>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={purge} onChange={(e) => setPurge(e.target.checked)} />
            {t('mailbox.purge')}
          </label>
          <div className="mt-1 flex gap-2">
            <button type="button" className={primary} disabled={busy} onClick={disconnect}>
              {t('mailbox.confirmDisconnect')}
            </button>
            <button type="button" className={quiet} onClick={() => setAsking(false)}>
              {t('mailbox.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {expired ? (
            <button
              type="button"
              className={primary}
              disabled={busy}
              onClick={() => connect(connection.provider)}
            >
              {t('mailbox.reconnect')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={primary}
                disabled={busy || connection.status !== 'active'}
                onClick={checkNow}
              >
                {t('mailbox.checkNow')}
              </button>
              <button
                type="button"
                className={quiet}
                disabled={busy}
                onClick={() => setStatus(connection.status === 'paused' ? 'active' : 'paused')}
              >
                {t(connection.status === 'paused' ? 'mailbox.resume' : 'mailbox.pause')}
              </button>
            </>
          )}
          <button type="button" className={quiet} disabled={busy} onClick={() => setAsking(true)}>
            {t('mailbox.disconnect')}
          </button>
        </div>
      )}
      {noteLine}
    </div>
  );
}
