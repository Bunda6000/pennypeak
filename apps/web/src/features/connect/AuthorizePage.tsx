import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { denyLink, readAuthorizeRequest } from './connectLinks';
import { CONNECTOR_LEVELS, type ConnectorLevel } from './levels';

const ALLOW_LABEL: Record<ConnectorLevel, MessageKey> = {
  read: 'conn.auth.allow',
  write: 'conn.auth.allowWrite',
  full: 'conn.auth.allowFull',
};

/** The Allow page: the chat app sends the person here; they pick what it may do, then Allow. */
export function AuthorizePage() {
  const { t } = useT();
  const { state, authedGet, authedSend } = useAuth();
  const location = useLocation();
  const request = readAuthorizeRequest(location.search);
  const [appName, setAppName] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(request === null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [level, setLevel] = useState<ConnectorLevel>('read');

  useEffect(() => {
    if (!request) return;
    let active = true;
    const query = new URLSearchParams({
      client_id: request.clientId,
      redirect_uri: request.redirectUri,
    });
    authedGet<{ clientName: string }>(`/oauth/authorize-info?${query.toString()}`)
      .then((info) => active && setAppName(info.clientName))
      .catch(() => active && setInvalid(true));
    return () => {
      active = false;
    };
    // The request is read from the address once; a change of address remounts the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authedGet, location.search]);

  async function allow() {
    if (!request || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const { redirectTo } = await authedSend<{ redirectTo: string }>('POST', '/oauth/authorize', {
        clientId: request.clientId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        codeChallengeMethod: request.codeChallengeMethod,
        state: request.state,
        scope: level,
      });
      window.location.assign(redirectTo);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  const email = state.status === 'authenticated' ? state.user.email : '';
  const app = appName ?? t('conn.auth.app');

  if (invalid || !request) {
    return (
      <section className="mx-auto max-w-md p-4">
        <p role="alert" className="mt-6 rounded-2xl bg-red-50 p-4 text-red-800">
          {t('conn.auth.bad')}
        </p>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-md p-4">
      <h1 className="mt-4 font-display text-2xl font-semibold text-gray-900">
        {t('conn.auth.title', { app })}
      </h1>
      <p className="mt-1 text-sm text-gray-600">{t('conn.auth.as', { email })}</p>

      <fieldset className="mt-4">
        <legend className="font-medium text-gray-900">{t('conn.auth.pick')}</legend>
        <div className="mt-2 flex flex-col gap-2">
          {CONNECTOR_LEVELS.map((item) => {
            const key = `conn.auth.level.${item}` as const;
            const chosen = level === item;
            return (
              <label
                key={item}
                className={`block cursor-pointer rounded-2xl border p-3 ${
                  chosen ? 'border-amber-400 bg-amber-50' : 'border-gray-200 bg-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="level"
                    value={item}
                    checked={chosen}
                    onChange={() => setLevel(item)}
                    className="size-4"
                  />
                  <span className="font-medium text-gray-900">{t(key)}</span>
                  {item === 'read' && (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800">
                      {t('conn.auth.tag.recommended')}
                    </span>
                  )}
                  {item === 'full' && (
                    <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs text-amber-900">
                      {t('conn.auth.tag.careful')}
                    </span>
                  )}
                </span>
                <span className="mt-1 block pl-6 text-sm text-gray-800">
                  {t(`${key}.can` as MessageKey)}
                </span>
                <span className="block pl-6 text-sm text-gray-600">
                  {t('conn.auth.cannotPrefix', {
                    text: t(`${key}.cannot` as MessageKey),
                  })}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <p className="mt-3 text-sm text-gray-600">
        {level === 'read' ? t('conn.auth.warn', { app }) : t(`conn.auth.warn.${level}`, { app })}
      </p>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {t('conn.auth.failed')}
        </p>
      )}
      <button
        type="button"
        disabled={busy || appName === null}
        onClick={() => void allow()}
        className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl bg-amber-300 px-4 font-medium text-gray-900 hover:bg-amber-200 disabled:opacity-60"
      >
        {t(ALLOW_LABEL[level])}
      </button>
      <a
        href={denyLink(request)}
        className="mt-2 flex min-h-12 w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-4 font-medium text-gray-900 hover:bg-gray-50"
      >
        {t('conn.auth.cancel')}
      </a>
    </section>
  );
}
