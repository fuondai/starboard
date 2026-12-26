import { useSyncExternalStore } from 'react';
import { isLang, usualCountry, type Lang } from '../../shared/languages';

export const THEMES = ['night', 'nebula', 'aurora', 'dusk', 'day'] as const;
export type Theme = (typeof THEMES)[number];

interface Prefs {
  lang: Lang;
  /** Two letters, or empty. */
  country: string;
  hideOriginals: boolean;
  theme: Theme;
  stars: boolean;
  largeText: boolean;
  /** Hides swear words and insults. */
  filter: boolean;
}

const saved = (name: string) => localStorage.getItem(`starboard.${name}`);

const lang: Lang = isLang(saved('lang') ?? '') ? (saved('lang') as Lang) : 'vi';

let prefs: Prefs = {
  lang,
  country: saved('country') ?? usualCountry(lang),
  hideOriginals: saved('hideOriginals') === '1',
  theme: THEMES.find((name) => name === saved('theme')) ?? 'night',
  stars: saved('stars') !== '0',
  largeText: saved('largeText') === '1',
  filter: saved('filter') !== '0',
};
const listeners = new Set<() => void>();

function apply(): void {
  const { dataset } = document.documentElement;
  dataset.theme = prefs.theme;
  dataset.text = prefs.largeText ? 'large' : 'normal';
  document.documentElement.lang = prefs.lang;
}
apply();

/** The country follows the language until someone picks another one. */
export const chooseLang = (lang: Lang): void =>
  setPrefs({ lang, country: prefs.country === usualCountry(prefs.lang) ? usualCountry(lang) : prefs.country });

export function setPrefs(patch: Partial<Prefs>): void {
  prefs = { ...prefs, ...patch };
  for (const [name, value] of Object.entries(prefs)) {
    localStorage.setItem(`starboard.${name}`, typeof value === 'boolean' ? (value ? '1' : '0') : value);
  }
  // Applied first, because the canvases read their colours from the page.
  apply();
  for (const listener of listeners) listener();
}

export const usePrefs = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => prefs,
  );
