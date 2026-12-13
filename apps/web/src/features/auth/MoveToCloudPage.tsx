import {
  type BackupFile,
  fieldErrors,
  loginSchema,
  registerSchema,
  type SessionResponse,
} from '@pennypeak/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ApiError, cloudApi } from '../../api/client';
import { errorKey } from '../../api/errorMessage';
import { PageHeader } from '../../components/PageHeader';
import { TextField } from '../../components/TextField';
import { deviceExport, deviceWipe } from '../../device/deviceClient';
import { useT } from '../../i18n/translate';
import { useAuth } from './AuthContext';

/**
 * Device to cloud (docs/adr/060-storage-modes.md): copy everything on this device into a PennyPeak
 * account, then switch to it. Nothing on the device is touched until the copy has succeeded.
 */
export function MoveToCloudPage() {
  const { t } = useT();
  const { mode, adoptCloudSession } = useAuth();
  const navigate = useNavigate();
  const [existing, setExisting] = useState(false);
  const [values, setValues] = useState({ email: '', password: '' });
  const [eraseDevice, setEraseDevice] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // An account that already has data, signed in and waiting for the person to choose what to do.
  const [used, setUsed] = useState<SessionResponse | null>(null);
  const waiting = useRef<SessionResponse | null>(null);

  /** Keeps the signed-in account that has data, in state for the screen and in a ref for leaving. */
  function hold(session: SessionResponse | null) {
    waiting.current = session;
    setUsed(session);
  }

  // Leaving with an account still signed in and nothing copied: sign it out again.
  useEffect(
    () => () => {
      const left = waiting.current;
      if (left) void cloudApi('POST', '/auth/logout', {}, left.accessToken).catch(() => null);
    },
    [],
  );

  if (mode !== 'device') return <Navigate to="/settings" replace />;

  const update = (field: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  /** The copy is safe in the cloud; only now may this device let go of its own. */
  async function finish(session: SessionResponse) {
    if (eraseDevice) await deviceWipe().catch(() => null);
    hold(null);
    adoptCloudSession(session);
    void navigate('/settings', { replace: true });
  }

  function showError(error: unknown) {
    if (error instanceof ApiError) {
      const key = errorKey(error);
      setErrors({ form: key ? t(key) : error.message, ...error.details });
    } else {
      setErrors({ form: t('store.failed') });
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = existing
      ? loginSchema.safeParse(values)
      : registerSchema.safeParse({ ...values });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setBusy(true);
    let session: SessionResponse | null = null;
    try {
      const backup = await deviceExport();
      session = await cloudApi<SessionResponse>(
        'POST',
        existing ? '/auth/login' : '/auth/register',
        existing ? parsed.data : { ...parsed.data, currency: backup.user.baseCurrency },
      );
      await cloudApi<unknown>('POST', '/backup', backup satisfies BackupFile, session.accessToken);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && session) {
        // The account has data of its own: keep it signed in and let the person choose.
        hold(session);
        setErrors({});
        setBusy(false);
        return;
      }
      // Best effort: do not leave a half-started cloud session behind.
      if (session)
        await cloudApi('POST', '/auth/logout', {}, session.accessToken).catch(() => null);
      showError(error);
      setBusy(false);
      return;
    }
    await finish(session);
  }

  /** Adds this device's data to the account that already has some; what it has is skipped. */
  async function addToAccount() {
    if (busy || !used) return;
    setErrors({});
    setBusy(true);
    try {
      const backup = await deviceExport();
      await cloudApi<unknown>(
        'POST',
        '/backup?mode=merge',
        backup satisfies BackupFile,
        used.accessToken,
      );
    } catch (error) {
      showError(error);
      setBusy(false);
      return;
    }
    await finish(used);
  }

  async function chooseAnotherAccount() {
    const left = used;
    hold(null);
    setErrors({});
    if (left) await cloudApi('POST', '/auth/logout', {}, left.accessToken).catch(() => null);
  }

  return (
    <section className="mx-auto max-w-md p-4">
      <PageHeader backTo="/settings" backLabel={t('set.title')} title={t('move.title')} />
      <p className="mt-1 text-sm text-gray-600">{t('move.intro')}</p>
      <div className="mt-4 flex gap-2" role="radiogroup" aria-label={t('move.title')}>
        {[
          [false, 'move.new'],
          [true, 'move.existing'],
        ].map(([value, label]) => (
          <button
            key={String(value)}
            type="button"
            role="radio"
            aria-checked={existing === value}
            onClick={() => setExisting(value as boolean)}
            className={`min-h-11 flex-1 rounded-xl border-2 px-3 text-sm font-medium ${
              existing === value
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                : 'border-gray-200 bg-white text-gray-800'
            }`}
          >
            {t(label as 'move.new' | 'move.existing')}
          </button>
        ))}
      </div>
      <form className="mt-4 flex flex-col gap-4" onSubmit={submit} noValidate>
        {errors.form && (
          <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {errors.form}
          </p>
        )}
        <TextField
          label={t('auth.email')}
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={update('email')}
          error={errors.email}
        />
        <TextField
          label={t('auth.password')}
          type="password"
          autoComplete={existing ? 'current-password' : 'new-password'}
          value={values.password}
          onChange={update('password')}
          error={errors.password}
        />
        <label className="flex items-start gap-3 text-sm text-gray-800">
          <input
            type="checkbox"
            checked={eraseDevice}
            onChange={(event) => setEraseDevice(event.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-emerald-700"
          />
          {t('move.eraseDevice')}
        </label>
        {used ? (
          <div className="flex flex-col gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
            <p role="status" className="text-sm text-gray-900">
              {t('move.accountUsedMerge')}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void addToAccount()}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
            >
              {busy ? t('store.moving') : t('move.merge')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void chooseAnotherAccount()}
              className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-60"
            >
              {t('move.otherAccount')}
            </button>
          </div>
        ) : (
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
          >
            {busy ? t('store.moving') : t('move.go')}
          </button>
        )}
      </form>
    </section>
  );
}
