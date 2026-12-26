import type { Lang } from '../../../shared/types';
import { translator } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { LangSelect } from './LangSelect';
import { Participants } from './Participants';
import { Star } from './Star';
import { ThemeToggle } from './ThemeToggle';

export function TopBar({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const { room, connection } = useSession();
  if (!room) return null;
  return (
    <header className="topbar">
      <span className="brand"><Star /> Starboard</span>
      <Participants lang={lang} />
      <span className={connection === 'connected' ? 'sr-only' : `status ${connection}`} role="status" data-testid="connection">
        <i />
        <span>{t(connection === 'idle' ? 'connecting' : connection)}</span>
      </span>
      <LangSelect label={t('your_language')} value={lang} change={(value) => session.send({ type: 'set_lang', lang: value })} />
      <ThemeToggle />
    </header>
  );
}
