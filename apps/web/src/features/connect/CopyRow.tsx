import { useState } from 'react';
import { useT } from '../../i18n/translate';

/** A value with a Copy button, for the parts of the ChatGPT setup that are typed in by hand. */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* The value stays visible and selectable, so it can still be copied by hand. */
    }
  }

  return (
    <div className="mt-2 flex items-center gap-2 rounded-xl border border-gray-300 bg-white p-2">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-600">{label}</p>
        <p className="break-all text-sm font-medium text-gray-900 select-all">{value}</p>
      </div>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`${t('conn.copy')}: ${label}`}
        className="min-h-11 shrink-0 rounded-xl border border-gray-300 px-3 text-sm font-medium hover:bg-gray-50"
      >
        {copied ? t('conn.copied') : t('conn.copy')}
      </button>
    </div>
  );
}
