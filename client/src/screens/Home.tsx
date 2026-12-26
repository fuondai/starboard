import { CreateIcon, HearingIcon, JoinIcon } from '../components/icons';
import { LangToggle } from '../components/LangToggle';
import { ThemeToggle } from '../components/ThemeToggle';
import { WorldScene } from '../components/WorldScene';
import { translator } from '../i18n';
import { usePrefs } from '../prefs';

export function Home({ choose, openSolo, notice }: { choose: (mode: 'create' | 'join') => void; openSolo: () => void; notice: string | null }) {
  const { lang } = usePrefs();
  const t = translator(lang);
  return (
    <main className="home">
      <WorldScene />
      <div className="corner"><ThemeToggle /><LangToggle /></div>
      <h1>Starboard</h1>
      <p>{t('tagline')}</p>
      {notice && <p className="warn" role="status">{notice}</p>}
      <div className="home-choices">
        <div className="home-actions">
          <button className="btn primary" onClick={() => choose('create')}><CreateIcon size={24} /> {t('create_meeting')}</button>
          <button className="btn secondary" onClick={() => choose('join')}><JoinIcon size={22} /> {t('join_meeting')}</button>
        </div>
        <button className="home-solo" onClick={openSolo}>
          <HearingIcon size={24} />
          <span><strong>{t('solo')}</strong>{t('solo_hint')}</span>
        </button>
      </div>
    </main>
  );
}
