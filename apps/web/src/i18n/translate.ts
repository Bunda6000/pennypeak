import { useMemo } from 'react';
import { getCurrency } from '../money';
import { type Language, useLanguage } from './language';
import { de, deCategoryNames } from './messages.de';
import { fr, frCategoryNames } from './messages.fr';
import { en, type MessageKey, mk, mkCategoryNames } from './messages';

const CATALOGS: Record<Language, Partial<Record<MessageKey, string>>> = { en, mk, de, fr };
const CATEGORY_NAMES: Record<Language, Readonly<Record<string, string>>> = {
  en: {},
  mk: mkCategoryNames,
  de: deCategoryNames,
  fr: frCategoryNames,
};

export type Params = Record<string, string | number>;

/**
 * The text for `key` in `language`, English when there is no translation, with placeholders filled.
 * `{currency}` is always the user's currency code, so labels like "Amount ({currency})" follow it.
 */
export function translate(language: Language, key: MessageKey, params: Params = {}): string {
  const text = CATALOGS[language][key] ?? en[key];
  const all: Params = { currency: getCurrency(), ...params };
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in all ? String(all[name]) : whole,
  );
}

/** A default category or group name in `language`; any other name is returned unchanged. */
export function categoryLabel(language: Language, name: string): string {
  return CATEGORY_NAMES[language][name] ?? name;
}

/** Translation helpers for a component; it re-renders when the language changes. */
export function useT() {
  const language = useLanguage();
  // The same functions until the language changes, so they are safe to depend on in effects.
  return useMemo(
    () => ({
      language,
      t: (key: MessageKey, params?: Params) => translate(language, key, params),
      category: (name: string) => categoryLabel(language, name),
    }),
    [language],
  );
}
