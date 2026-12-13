import { useT } from '../../i18n/translate';
import { useAuth } from './AuthContext';

/** Shown when the data kept on this device cannot be opened (private browsing, no space left). */
export function DeviceProblem({ detail }: { detail: string }) {
  const { t } = useT();
  const { retryDevice, chooseCloud } = useAuth();
  return (
    <section className="mx-auto max-w-sm p-6" role="alert">
      <h1 className="font-display text-xl font-bold">{t('dev.failedTitle')}</h1>
      <p className="mt-2 text-sm text-gray-700">{t('dev.failedText')}</p>
      <p className="mt-2 break-words text-xs text-gray-500">{detail.split('\n')[0]}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={retryDevice}
          className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800"
        >
          {t('dev.retry')}
        </button>
        <button
          type="button"
          onClick={chooseCloud}
          className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 py-2 hover:bg-gray-50"
        >
          {t('dev.cloud')}
        </button>
      </div>
    </section>
  );
}
