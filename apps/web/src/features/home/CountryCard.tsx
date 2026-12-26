import { useState } from 'react';
import { CountryField } from '../../components/CountryField';
import { guessCountry } from '../../countryGuess';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';

const KEY = 'pp.countryAsked';

function askedBefore(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/** Asks people who joined before PennyPeak knew about countries, once. Settings has it too. */
export function CountryCard() {
  const { t } = useT();
  const { state, changeCountry } = useAuth();
  const [country, setCountry] = useState(guessCountry);
  const [closed, setClosed] = useState(askedBefore);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // An older server does not send the field at all: nothing to ask then.
  if (closed || state.status !== 'authenticated' || state.user.country !== null) return null;

  async function save() {
    if (!country) return;
    setBusy(true);
    setFailed(false);
    try {
      await changeCountry(country);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  function later() {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Without storage the question comes back next time.
    }
    setClosed(true);
  }

  return (
    <div className="mt-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <CountryField value={country} onChange={setCountry} disabled={busy} />
      {failed && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {t('country.failed')}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={busy || !country}
          onClick={() => void save()}
          className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
        >
          {t('country.save')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={later}
          className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50"
        >
          {t('country.later')}
        </button>
      </div>
    </div>
  );
}
