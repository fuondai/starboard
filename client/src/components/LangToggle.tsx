import { uiLang } from '../../../shared/languages';
import { translator } from '../i18n';
import { chooseLang, usePrefs } from '../prefs';

/** Vietnamese or English for the buttons and menus. */
export function LangToggle() {
  const { lang } = usePrefs();
  return (
    <div className="segmented" role="group" aria-label={translator(lang)('ui_language')}>
      {(['vi', 'en'] as const).map((value) => (
        <button
          type="button"
          key={value}
          aria-pressed={uiLang(lang) === value}
          onClick={() => chooseLang(value)}
        >
          {value.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
