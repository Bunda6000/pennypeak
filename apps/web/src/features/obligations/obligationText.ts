import { daysOverdue } from '@pennypeak/finance-engine';
import type { BillResponse, ObligationResponse } from '@pennypeak/shared';
import { dateFormat } from '../../i18n/dates';
import { currentLocale, getLanguage } from '../../i18n/language';
import { translate } from '../../i18n/translate';
import { ordinal } from '../income/incomeText';
import { formatMonth } from '../spending/months';

export const MONTH_NAMES_EN = [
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
] as const;

export const MONTH_NAMES_MK = [
  'Јан',
  'Фев',
  'Мар',
  'Апр',
  'Мај',
  'Јун',
  'Јул',
  'Авг',
  'Сеп',
  'Окт',
  'Ное',
  'Дек',
] as const;

export const MONTH_NAMES_DE = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
] as const;

export const MONTH_NAMES_FR = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
] as const;

const MONTH_NAMES_BY_LANGUAGE = {
  en: MONTH_NAMES_EN,
  mk: MONTH_NAMES_MK,
  de: MONTH_NAMES_DE,
  fr: MONTH_NAMES_FR,
} as const;

/** The short month names in the language in use. */
export const monthNames = () => MONTH_NAMES_BY_LANGUAGE[getLanguage()];
export const MONTH_NAMES = MONTH_NAMES_EN;

/** How often a bill comes: "Every month", "Every 3 months", or the chosen months in calendar order. */
export function describeWhen(obligation: ObligationResponse): string {
  const language = getLanguage();
  if (obligation.recurrence === 'monthly') return translate(language, 'obt.everyMonth');
  if (obligation.recurrence === 'every_n_months') {
    return translate(language, 'obt.everyN', { n: obligation.everyNMonths ?? 0 });
  }
  const months = [...(obligation.months ?? [])].sort((a, b) => a - b);
  return months.map((m) => monthNames()[m - 1]).join(', ');
}

/** The line under an obligation's name: when it is due and for how long. */
export function describeObligation(obligation: ObligationResponse): string {
  const language = getLanguage();
  const until = obligation.endMonth
    ? translate(language, 'obt.until', { month: formatMonth(obligation.endMonth) })
    : translate(language, 'obt.ongoing');
  return translate(language, 'obt.line', {
    when: describeWhen(obligation),
    day: ordinal(obligation.dueDay),
    from: formatMonth(obligation.startMonth),
    until,
  });
}

/** "Nov 15" for a bill's due date ("2026-11-15"). */
export function formatDueDate(bill: Pick<BillResponse, 'dueDate'>): string {
  return dateFormat(currentLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${bill.dueDate}T00:00:00Z`),
  );
}

/** "1 day late" or "3 days late" for an unpaid bill; empty when it is not late yet. */
export function describeLate(dueDate: string, today: string): string {
  const days = daysOverdue(dueDate, today);
  if (days === 0) return '';
  return days === 1
    ? translate(getLanguage(), 'bills.lateOne')
    : translate(getLanguage(), 'bills.lateMany', { n: days });
}
