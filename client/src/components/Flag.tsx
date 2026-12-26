import { useMemo } from 'react';
import { uiLang } from '../../../shared/languages';
import { countries, countryName, flagUrl } from '../flags';
import { translator } from '../i18n';
import { useSession } from '../net/useSession';
import { usePrefs } from '../prefs';

export function Flag({ country, size = 20 }: { country: string; size?: number }) {
  const { lang } = usePrefs();
  const url = flagUrl(country);
  if (!url) return null;
  const name = countryName(country, uiLang(lang));
  return <img className="flag" src={url} alt={name} title={name} width={size} height={size * 0.75} data-testid="flag" />;
}

/** The flag of whoever wrote something. Someone who has left keeps the one they had then. */
export function AuthorFlag({ by, size }: { by: { authorId: string; country: string }; size?: number }) {
  const { room } = useSession();
  return <Flag country={room?.participants.find((p) => p.id === by.authorId)?.country || by.country} size={size} />;
}

export function CountrySelect({ value, change }: { value: string; change: (country: string) => void }) {
  const { lang } = usePrefs();
  const t = translator(lang);
  const list = useMemo(() => countries(uiLang(lang)), [uiLang(lang)]);
  return (
    <label className="field">
      <span>{t('your_country')}</span>
      <span className="with-flag">
        <Flag country={value} size={28} />
        <select name="country" value={value} onChange={(e) => change(e.target.value)}>
          <option value="">{t('choose_country')}</option>
          {list.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
      </span>
    </label>
  );
}
