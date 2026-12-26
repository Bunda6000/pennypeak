import { MK_MONTHS, MK_MONTHS_SHORT, MK_WEEKDAYS, MK_WEEKDAYS_SHORT } from './names.mk';

const ENGLISH_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const ENGLISH_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * `Intl.DateTimeFormat` that also knows Macedonian in Chrome and Edge, which leave it out and would
 * write "2026 M12". There the day is written the British way, in the same order, with our own names.
 */
export function dateFormat(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): { format: (date: Date) => string } {
  const missing =
    locale.startsWith('mk') && Intl.DateTimeFormat.supportedLocalesOf(locale).length === 0;
  if (!missing) return new Intl.DateTimeFormat(locale, options);
  const british = new Intl.DateTimeFormat('en-GB', options);
  const name = (value: string, from: string[], to: string[]) =>
    to[from.indexOf(value.slice(0, 3))] ?? value;
  return {
    format: (date) =>
      british
        .formatToParts(date)
        .map(({ type, value }) => {
          if (type === 'month') {
            const names = options.month === 'long' ? MK_MONTHS : MK_MONTHS_SHORT;
            return name(value, ENGLISH_MONTHS, names);
          }
          if (type === 'weekday') {
            const names = options.weekday === 'long' ? MK_WEEKDAYS : MK_WEEKDAYS_SHORT;
            return name(value, ENGLISH_WEEKDAYS, names);
          }
          return value;
        })
        .join(''),
  };
}
