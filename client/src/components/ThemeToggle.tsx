import { useEffect, useRef, useState } from 'react';
import { translator } from '../i18n';
import { setPrefs, THEMES, usePrefs } from '../prefs';
import { PaletteIcon } from './icons';

/** Opens the choices for the look of the app: colours, stars and text size. */
export function ThemeToggle() {
  const { lang, theme, stars, largeText } = usePrefs();
  const t = translator(lang);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="look" ref={box}>
      <button type="button" className="icon-btn" data-testid="theme" title={t('look')} aria-label={t('look')} aria-expanded={open} onClick={() => setOpen(!open)}><PaletteIcon /></button>
      {open && (
        <div className="look-menu" role="dialog" aria-label={t('look')}>
          <h2>{t('look')}</h2>
          <ul>
            {THEMES.map((name) => (
              <li key={name}>
                <button type="button" aria-pressed={theme === name} data-look={name} onClick={() => setPrefs({ theme: name })}><i />{t(`theme_${name}`)}</button>
              </li>
            ))}
          </ul>
          <label className="check"><input type="checkbox" checked={stars} onChange={(e) => setPrefs({ stars: e.target.checked })} /> {t('look_stars')}</label>
          <label className="check"><input type="checkbox" checked={largeText} onChange={(e) => setPrefs({ largeText: e.target.checked })} /> {t('look_large_text')}</label>
        </div>
      )}
    </div>
  );
}
