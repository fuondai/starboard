import { englishName, LANGS, nativeName, type Lang } from '../../../shared/languages';

/** The language a person speaks and reads in the meeting. */
export function LangSelect({ value, change, label }: { value: Lang; change: (lang: Lang) => void; label: string }) {
  return (
    <select name="language" className="lang-select" aria-label={label} title={label} value={value} onChange={(e) => change(e.target.value as Lang)}>
      {LANGS.map((lang) => <option key={lang} value={lang}>{lang === 'vi' || nativeName(lang) === englishName(lang) ? nativeName(lang) : `${nativeName(lang)} (${englishName(lang)})`}</option>)}
    </select>
  );
}
