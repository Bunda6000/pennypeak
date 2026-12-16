import { PageHeader } from '../../components/PageHeader';
import { useT } from '../../i18n/translate';
import { claudeInstallLink } from './connectLinks';
import { CopyRow } from './CopyRow';
import { useConnector } from './useConnector';

/** Connect Claude: one button opens Claude with the name and address already filled in. */
export function ConnectClaudePage() {
  const { t } = useT();
  const { data, failed } = useConnector();
  const steps = ['conn.claude.1', 'conn.claude.2', 'conn.claude.3', 'conn.claude.4'] as const;

  return (
    <section className="mx-auto max-w-md p-4 md:max-w-xl">
      <PageHeader backTo="/connect" backLabel={t('conn.back')} title={t('conn.stepsClaude')} />
      <ol className="mt-3 flex flex-col gap-3">
        {steps.map((key, i) => (
          <li key={key} className="flex gap-3 rounded-2xl border border-gray-200 bg-white p-4">
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gray-900 text-sm font-medium text-white"
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-gray-900">{t(key)}</p>
              {i === 0 && data && (
                <a
                  href={claudeInstallLink(data.mcpUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex min-h-11 items-center justify-center rounded-xl bg-amber-300 px-4 py-2 font-medium text-gray-900 hover:bg-amber-200"
                >
                  {t('conn.claude.open')}
                </a>
              )}
            </div>
          </li>
        ))}
      </ol>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {t('conn.loadFailed')}
        </p>
      )}
      <p className="mt-4 text-sm text-gray-600">{t('conn.claude.note')}</p>
      {data && <CopyRow label={t('conn.gpt.address')} value={data.mcpUrl} />}
    </section>
  );
}
