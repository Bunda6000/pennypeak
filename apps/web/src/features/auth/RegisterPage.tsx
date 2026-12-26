import {
  CURRENCY_CODES,
  type CurrencyCode,
  fieldErrors,
  PASSWORD_MIN_LENGTH,
  registerSchema,
} from '@pennypeak/shared';
import { type FormEvent, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { ApiError } from '../../api/client';
import { errorKey } from '../../api/errorMessage';
import { TextField } from '../../components/TextField';
import { CountryField } from '../../components/CountryField';
import { currencyFor, firstGuess } from '../../countryGuess';
import { currencyName } from '../../currencyName';
import { useT } from '../../i18n/translate';
import { LegalLinks } from '../legal/LegalLinks';
import { useAuth } from './AuthContext';
import { PublicHeader } from './PublicHeader';

type Errors = Record<string, string>;

/** Sign-up: the new account is logged in at once and lands on the home screen (ADR-042). */
export function RegisterPage() {
  const { t } = useT();
  const { state, register } = useAuth();
  const [values, setValues] = useState({ email: '', displayName: '', password: '' });
  const [guess] = useState(firstGuess);
  const [country, setCountry] = useState(guess.country);
  const [currency, setCurrency] = useState<CurrencyCode>(guess.currency);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);

  if (state.status === 'authenticated') return <Navigate to="/" replace />;

  const update = (field: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = registerSchema.safeParse({ ...values, currency, ...(country && { country }) });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      await register(parsed.data);
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { form: errorKey(error) ? t(errorKey(error)!) : error.message, ...error.details }
          : { form: t('auth.somethingWrong') },
      );
      setSubmitting(false);
    }
  }

  return (
    <>
      <PublicHeader />
      <section className="mx-auto max-w-sm p-4 md:p-6">
        <h1 className="font-display text-xl font-bold sm:text-2xl">{t('reg.title')}</h1>
        <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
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
            autoComplete="new-password"
            value={values.password}
            onChange={update('password')}
            error={errors.password}
            hint={t('reg.hint', { n: PASSWORD_MIN_LENGTH })}
          />
          <CountryField
            value={country}
            onChange={(next) => {
              setCountry(next);
              setCurrency(currencyFor(next) ?? currency);
            }}
          />
          <div className="block text-sm">
            <label htmlFor="reg-currency" className="font-medium text-gray-800">
              {t('reg.currency')}
            </label>
            <select
              id="reg-currency"
              value={currency}
              onChange={(event) => setCurrency(event.target.value as CurrencyCode)}
              aria-describedby="reg-currency-hint"
              className="mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 py-2"
            >
              {CURRENCY_CODES.map((code) => (
                <option key={code} value={code}>
                  {currencyName(code)}
                </option>
              ))}
            </select>
            <span id="reg-currency-hint" className="mt-1 block text-xs text-gray-600">
              {t('reg.currencyHint')}
            </span>
          </div>
          <TextField
            label={t('reg.name')}
            autoComplete="name"
            value={values.displayName}
            onChange={update('displayName')}
            error={errors.displayName}
          />
          <button
            type="submit"
            disabled={submitting}
            className="min-h-11 rounded-xl bg-emerald-700 shadow-sm hover:bg-emerald-800 px-4 py-2 font-medium text-white disabled:opacity-60"
          >
            {submitting ? t('reg.creating') : t('reg.create')}
          </button>
        </form>
        <p className="mt-6 text-sm">
          <Link to="/start" className="text-emerald-700 underline">
            {t('reg.orDevice')}
          </Link>
        </p>
        <p className="mt-3 text-sm text-gray-600">
          {t('reg.haveAccount')}{' '}
          <Link to="/login" className="text-emerald-700 underline">
            {t('auth.logIn')}
          </Link>
        </p>
        <LegalLinks deletion={false} />
      </section>
    </>
  );
}
