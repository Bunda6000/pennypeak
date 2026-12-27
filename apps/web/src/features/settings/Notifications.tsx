import type { PushConfigResponse, PushKinds } from '@pennypeak/shared';
import { useEffect, useState } from 'react';
import { Switch } from '../../components/Switch';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { keyToBytes, pushSupported } from './pushSupport';

type View =
  | { kind: 'loading' }
  | { kind: 'hidden' }
  | { kind: 'unsupported' }
  | { kind: 'ready'; publicKey: string; on: boolean };

/**
 * Settings → "Notifications" (Web Push): on or off for this device, and which ones the person wants
 * on all their devices. Off by default; turning them on asks the phone for permission.
 */
export function Notifications() {
  const { authedGet, authedSend } = useAuth();
  const { t, language } = useT();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [kinds, setKinds] = useState<PushKinds | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    authedGet<PushConfigResponse>('/push/config')
      .then(async (config) => {
        if (!active) return;
        setKinds(config.kinds ?? null);
        if (!config.publicKey) return setView({ kind: 'hidden' });
        if (!pushSupported()) return setView({ kind: 'unsupported' });
        // "On" means this device has a live subscription that the server also knows about.
        const registration = await navigator.serviceWorker.getRegistration();
        const local = await registration?.pushManager.getSubscription();
        if (active)
          setView({
            kind: 'ready',
            publicKey: config.publicKey,
            on: Boolean(local) && config.subscribed,
          });
      })
      .catch(() => active && setView({ kind: 'hidden' }));
    return () => {
      active = false;
    };
  }, [authedGet]);

  async function turnOn(publicKey: string) {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setMessage({ text: t('push.denied'), ok: false });
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyToBytes(publicKey),
        }));
      const json = subscription.toJSON();
      await authedSend('POST', '/push/subscriptions', {
        endpoint: json.endpoint,
        keys: json.keys,
        language,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      setView({ kind: 'ready', publicKey, on: true });
      setMessage({ text: t('push.enabled'), ok: true });
    } catch {
      setMessage({ text: t('push.failed'), ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function turnOff(publicKey: string) {
    setBusy(true);
    setMessage(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await authedSend('DELETE', '/push/subscriptions', { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setView({ kind: 'ready', publicKey, on: false });
      setMessage({ text: t('push.disabled'), ok: true });
    } catch {
      setMessage({ text: t('push.failed'), ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function choose(change: Partial<PushKinds>) {
    if (!kinds) return;
    const before = kinds;
    const next = { ...kinds, ...change };
    setKinds(next);
    setMessage(null);
    try {
      await authedSend('PUT', '/push/kinds', next);
    } catch {
      setKinds(before);
      setMessage({ text: t('push.failed'), ok: false });
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage(null);
    try {
      const { delivered } = await authedSend<{ delivered: number }>('POST', '/push/test');
      if (delivered > 0) {
        setMessage({ text: t('push.testSent'), ok: true });
      } else {
        // Nobody received it: the push service dropped this phone. Offer "Turn on" again.
        setView((current) => (current.kind === 'ready' ? { ...current, on: false } : current));
        setMessage({ text: t('push.gone'), ok: false });
      }
    } catch {
      setMessage({ text: t('push.failed'), ok: false });
    } finally {
      setBusy(false);
    }
  }

  if (view.kind === 'loading' || view.kind === 'hidden') return null;

  return (
    <section aria-labelledby="push-title" className="mt-6">
      <h2 id="push-title" className="font-display text-xl font-semibold text-gray-900">
        {t('push.title')}
      </h2>
      <p className="mt-1 text-sm text-gray-600">{t('push.intro')}</p>
      {view.kind === 'unsupported' ? (
        <p className="mt-2 text-sm text-gray-700">{t('push.unsupported')}</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void (view.on ? turnOff(view.publicKey) : turnOn(view.publicKey))}
            className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-60"
          >
            {view.on ? t('push.turnOff') : t('push.turnOn')}
          </button>
          {view.on && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void sendTest()}
              className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
            >
              {t('push.test')}
            </button>
          )}
        </div>
      )}
      {view.kind === 'ready' && view.on && kinds && (
        <div className="mt-3 divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white px-4 shadow-sm">
          <Switch
            label={t('push.newBills')}
            hint={t('push.newBillsHint')}
            on={kinds.newBills}
            onChange={(newBills) => void choose({ newBills })}
          />
          <Switch
            label={t('push.dueSoon')}
            hint={t('push.dueSoonHint')}
            on={kinds.dueSoon}
            onChange={(dueSoon) => void choose({ dueSoon })}
          />
          {kinds.weekly !== undefined && (
            <Switch
              label={t('push.weekly')}
              hint={t('push.weeklyHint')}
              on={kinds.weekly}
              onChange={(weekly) => void choose({ weekly })}
            />
          )}
          {kinds.limits !== undefined && (
            <Switch
              label={t('push.limits')}
              hint={t('push.limitsHint')}
              on={kinds.limits}
              onChange={(limits) => void choose({ limits })}
            />
          )}
          <Switch
            label={t('push.coachNotes')}
            hint={t('push.coachNotesHint')}
            on={kinds.coachNotes}
            onChange={(coachNotes) => void choose({ coachNotes })}
          />
        </div>
      )}
      <p
        role={message && !message.ok ? 'alert' : 'status'}
        className={`mt-2 min-h-5 text-sm ${message && !message.ok ? 'text-red-700' : 'text-gray-600'}`}
      >
        {message?.text ?? ''}
      </p>
      <p className="text-xs text-gray-600">{t('push.note')}</p>
    </section>
  );
}
