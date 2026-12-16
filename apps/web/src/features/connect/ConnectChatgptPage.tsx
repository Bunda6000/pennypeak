import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { CopyRow } from './CopyRow';
import { useConnector } from './useConnector';

/** Connect ChatGPT: it has no prefilled link, so the name and address are copied in by hand. */
export function ConnectChatgptPage() {
  const { t } = useT();
  const { data, failed } = useConnector();

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-xl">
      <PageHeader backTo="/connect" backLabel={t('conn.back')} title={t('conn.stepsChatgpt')} />
      <p className="mt-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
        {t('conn.gpt.notice')}
      </p>
      <ol className="mt-3 flex flex-col gap-3">
        <Step n={1}>
          <p className="text-gray-900">{t('conn.gpt.1')}</p>
          <a
            href="https://chatgpt.com"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 flex min-h-11 items-center justify-center rounded-xl border border-gray-300 px-4 py-2 font-medium text-gray-900 hover:bg-gray-50"
          >
            {t('conn.gpt.open')}
          </a>
        </Step>
        <Step n={2}>
          <p className="text-gray-900">{t('conn.gpt.2')}</p>
          <CopyRow label={t('conn.gpt.name')} value="PennyPeak" />
          {data && <CopyRow label={t('conn.gpt.address')} value={data.mcpUrl} />}
          <p className="mt-2 text-sm text-gray-600">{t('conn.gpt.oauth')}</p>
        </Step>
        <Step n={3}>
          <p className="text-gray-900">{t('conn.gpt.3')}</p>
        </Step>
        <Step n={4}>
          <p className="text-gray-900">{t('conn.gpt.4')}</p>
        </Step>
      </ol>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {t('conn.loadFailed')}
        </p>
      )}
      <p className="mt-4 text-sm text-gray-600">{t('conn.gpt.warn')}</p>
    </section>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 rounded-2xl border border-gray-200 bg-white p-4">
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gray-900 text-sm font-medium text-white"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
