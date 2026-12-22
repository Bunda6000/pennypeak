import { localDay } from '../../format';
import { useT } from '../../i18n/translate';
import { inLanguage, quoteForDay } from './quotes';

/** One sentence about money a day, quietly at the end of Home. */
export function QuoteLine() {
  const { t, language } = useT();
  const quote = quoteForDay(localDay());
  return (
    <figure aria-label={t('quote.title')} className="mt-8 px-2 text-center text-sm text-gray-600">
      <blockquote>“{inLanguage(quote.text, language)}”</blockquote>
      <figcaption className="mt-1">— {inLanguage(quote.author, language)}</figcaption>
    </figure>
  );
}
