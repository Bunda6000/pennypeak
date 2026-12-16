import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { denyLink, readAuthorizeRequest } from './connectLinks';

/** The Allow page: the chat app sends the person here, and Allow hands it a read-only code. */
export function AuthorizePage() {
  const { t } = useT();
  const { state, authedGet, authedSend } = useAuth();
  const location = useLocation();
  const request = readAuthorizeRequest(location.search);
  const [appName, setAppName] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(request === null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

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

      <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-4">
        <h2 className="font-medium text-gray-900">{t('conn.auth.can')}</h2>
        <ul className="mt-1 list-disc pl-5 text-sm text-gray-800">
          <li>{t('conn.auth.can1')}</li>
          <li>{t('conn.auth.can2')}</li>
          <li>{t('conn.auth.can3')}</li>
        </ul>
        <h2 className="mt-3 font-medium text-gray-900">{t('conn.auth.cannot')}</h2>
        <ul className="mt-1 list-disc pl-5 text-sm text-gray-800">
          <li>{t('conn.auth.cannot1')}</li>
          <li>{t('conn.auth.cannot2')}</li>
        </ul>
      </div>

      <p className="mt-3 text-sm text-gray-600">{t('conn.auth.warn', { app })}</p>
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
        {t('conn.auth.allow')}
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
