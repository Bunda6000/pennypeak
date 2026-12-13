import { Link, Navigate } from 'react-router';
import { Logo } from '../../components/NavIcon';
import { LanguageSwitch } from '../../i18n/LanguageSwitch';
import type { MessageKey } from '../../i18n/messages';
import { useT } from '../../i18n/translate';
import { useAuth } from '../auth/AuthContext';
import { LegalLinks } from '../legal/LegalLinks';

const POINTS: MessageKey[] = ['welcome.point1', 'welcome.point2', 'welcome.point3'];

/** The first screen a visitor without an account sees: what PennyPeak is, and one big way in. */
export function WelcomePage() {
  const { t } = useT();
  const { state } = useAuth();
  if (state.status === 'authenticated') return <Navigate to="/" replace />;

  return (
    <section className="mx-auto flex min-h-dvh max-w-sm flex-col p-4 md:min-h-0 md:p-6 md:pt-16">
      <div className="flex justify-end">
        <LanguageSwitch />
      </div>
      <div className="mt-10 flex flex-col items-center text-center">
        <Logo size={88} />
        <h1 className="mt-4 font-display text-3xl font-bold">PennyPeak</h1>
        <p className="mt-2 text-base text-gray-700">{t('welcome.tagline')}</p>
      </div>
      <ul className="mt-8 flex flex-col gap-3">
        {POINTS.map((point) => (
          <li key={point} className="flex items-start gap-3 text-sm text-gray-800">
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-[11px] text-white"
            >
              ✓
            </span>
            {t(point)}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-3 pt-10 md:mt-10">
        <Link
          to="/start"
          className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white shadow-sm hover:bg-emerald-800"
        >
          {t('welcome.start')}
        </Link>
        <Link
          to="/login"
          className="flex min-h-12 items-center justify-center rounded-xl border border-gray-300 bg-white px-4 py-2 font-medium text-gray-800 hover:bg-gray-50"
        >
          {t('welcome.haveAccount')}
        </Link>
      </div>
      <LegalLinks deletion={false} />
    </section>
  );
}
