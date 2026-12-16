import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { formatDay } from '../../format';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { CONNECTOR_LEVELS } from './levels';
import { useConnector } from './useConnector';

const SEES: MessageKey[] = [
  'conn.see.spending',
  'conn.see.income',
  'conn.see.goals',
  'conn.see.forecast',
  'conn.see.bills',
  'conn.see.health',
];

const BUTTON =
  'flex min-h-11 flex-1 items-center justify-center rounded-xl px-4 py-2 text-center font-medium';

/** Use PennyPeak in Claude or ChatGPT: start a connection and see or remove the connected apps. */
export function ConnectPage() {
  const { t } = useT();
  const { mode } = useAuth();
  const { data, failed, trash, disconnect, restore } = useConnector();
  const [problem, setProblem] = useState(false);
  const [restoreProblem, setRestoreProblem] = useState(false);
  const onDevice = mode === 'device';

  async function remove(id: string) {
    setProblem(false);
    try {
      await disconnect(id);
    } catch {
      setProblem(true);
    }
  }

  async function putBack(id: string) {
    setRestoreProblem(false);
    try {
      await restore(id);
    } catch {
      setRestoreProblem(true);
    }
  }

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-xl">
      <PageHeader backTo="/settings" backLabel={t('goals.home')} title={t('conn.title')} />
      <p className="mt-2 text-sm text-gray-600">{t('conn.intro')}</p>

      {onDevice ? (
        <p className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          {t('conn.deviceOnly')}
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              to="/connect/claude"
              className={`${BUTTON} bg-amber-300 text-gray-900 hover:bg-amber-200`}
            >
              {t('conn.connectClaude')}
            </Link>
            <Link
              to="/connect/chatgpt"
              className={`${BUTTON} border border-gray-300 bg-white text-gray-900 hover:bg-gray-50`}
            >
              {t('conn.connectChatgpt')}
            </Link>
          </div>

          <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="font-display text-lg font-semibold text-gray-900">{t('conn.sees')}</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {SEES.map((key) => (
                <li key={key} className="rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-800">
                  {t(key)}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-gray-600">{t('conn.seesNot')}</p>
          </div>

          <div className="mt-3 rounded-2xl border border-gray-200 bg-white p-4">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              {t('conn.levels.title')}
            </h2>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-gray-800">
              {CONNECTOR_LEVELS.map((level) => (
                <li key={level}>
                  <span className="font-medium">{t(`conn.level.${level}`)}</span>
                  {' · '}
                  {t(`conn.auth.level.${level}.can`)}
                </li>
              ))}
            </ul>
          </div>

          <h2 className="mt-6 font-display text-lg font-semibold text-gray-900">
            {t('conn.connected')}
          </h2>
          {failed && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {t('conn.loadFailed')}
            </p>
          )}
          {problem && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {t('conn.disconnectFailed')}
            </p>
          )}
          {data && data.grants.length === 0 && (
            <p className="mt-2 text-sm text-gray-600">{t('conn.none')}</p>
          )}
          <ul className="mt-2 flex flex-col gap-2">
            {data?.grants.map((app) => (
              <li
                key={app.id}
                className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-gray-900">
                    {app.clientName}
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-normal text-gray-800">
                      {t(`conn.level.${app.scope ?? 'read'}`)}
                    </span>
                  </p>
                  <p className="text-sm text-gray-600">
                    {t('conn.meta', { date: formatDay(app.createdAt.slice(0, 10)) })} ·{' '}
                    {app.lastUsedAt
                      ? t('conn.lastUsed', { date: formatDay(app.lastUsedAt.slice(0, 10)) })
                      : t('conn.neverUsed')}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t('conn.disconnectLabel', { name: app.clientName })}
                  onClick={() => void remove(app.id)}
                  className="min-h-11 rounded-xl border border-red-300 px-3 text-sm font-medium text-red-700 hover:bg-red-50"
                >
                  {t('conn.disconnect')}
                </button>
              </li>
            ))}
          </ul>

          <p className="mt-2 text-sm text-gray-600">{t('conn.levels.note')}</p>

          {trash.length > 0 && (
            <>
              <h2 className="mt-6 font-display text-lg font-semibold text-gray-900">
                {t('conn.trash.title')}
              </h2>
              <p className="mt-1 text-sm text-gray-600">{t('conn.trash.intro')}</p>
              {restoreProblem && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {t('conn.trash.failed')}
                </p>
              )}
              <ul className="mt-2 flex flex-col gap-2">
                {trash.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-gray-900">{item.label}</p>
                      <p className="text-sm text-gray-600">
                        {t('conn.trash.meta', {
                          kind: t(`conn.trash.kind.${item.kind}`),
                          app: item.deletedBy,
                          date: formatDay(item.deletedAt.slice(0, 10)),
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={t('conn.trash.restoreLabel', { name: item.label })}
                      onClick={() => void putBack(item.id)}
                      className="min-h-11 rounded-xl border border-gray-300 px-3 text-sm font-medium text-gray-900 hover:bg-gray-50"
                    >
                      {t('conn.trash.restore')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="mt-5 text-sm text-gray-600">{t('conn.privacy')}</p>
        </>
      )}
    </section>
  );
}
