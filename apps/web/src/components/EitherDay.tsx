import { dateFormat } from '../i18n/dates';
import { asWritten } from '@pennypeak/shared';
import { currentLocale } from '../i18n/language';
import { useT } from '../i18n/translate';

/** "8 January": the month in letters, so the two can never be mixed up. */
const inWords = (day: string) =>
  dateFormat(currentLocale(), {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/** "01/08/2027" is 8 January in some countries and 1 August in others: the person says which. */
export function EitherDay({
  options,
  value,
  missing = false,
  onChange,
}: {
  options: string[];
  value: string;
  missing?: boolean;
  onChange: (day: string) => void;
}) {
  const { t } = useT();
  return (
    <fieldset className="mt-3">
      <legend className="text-sm text-gray-800">
        {t('day.which', { day: asWritten(options) })}
      </legend>
      <div className="mt-1 flex gap-2">
        {options.map((day) => (
          <button
            key={day}
            type="button"
            aria-pressed={value === day}
            onClick={() => onChange(day)}
            className={`min-h-11 flex-1 rounded-xl border px-3 text-sm font-medium ${
              value === day
                ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
            }`}
          >
            {inWords(day)}
          </button>
        ))}
      </div>
      {missing && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {t('day.missing')}
        </p>
      )}
    </fieldset>
  );
}
