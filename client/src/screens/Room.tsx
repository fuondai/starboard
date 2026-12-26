import { useCallback, useEffect, useRef, useState } from 'react';
import { Board } from '../components/Board';
import { DebugPanel } from '../components/DebugPanel';
import { Composer, Dock, type PanelTab } from '../components/Dock';
import { Banners, Toast } from '../components/Notices';
import { SidePanel } from '../components/SidePanel';
import { TopBar } from '../components/TopBar';
import { WebPanel } from '../components/WebPanel';
import { translator } from '../i18n';
import { useSession } from '../net/useSession';
import { setPrefs, usePrefs } from '../prefs';

export function Room({ onLeave }: { onLeave: () => void }) {
  const { room, you, ended } = useSession();
  const prefs = usePrefs();
  const me = room?.participants.find((p) => p.id === you);
  const lang = me?.lang ?? prefs.lang;
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const debug = new URLSearchParams(location.search).get('debug') === '1';
  const t = translator(lang);

  // The panel follows your newest idea, unless you closed it or already put something on that card.
  const [webFor, setWebFor] = useState<string | null>(null);
  const offered = useRef<Set<string> | null>(null);
  const closeWeb = useCallback(() => setWebFor(null), []);
  const newest = room?.cards.findLast((c) => c.authorId === you);
  useEffect(() => {
    // Ideas from before you opened this page are not offered again.
    offered.current ??= new Set(room?.cards.map((c) => c.id));
    if (!newest || newest.attachment || newest.suggestions.length === 0 || offered.current.has(newest.id)) return;
    offered.current.add(newest.id);
    setWebFor(newest.id);
  }, [newest]);
  useEffect(() => {
    const open = (event: Event) => setWebFor((event as CustomEvent<string>).detail);
    window.addEventListener('starboard:web', open);
    return () => window.removeEventListener('starboard:web', open);
  }, []);
  const webIndex = room?.cards.findIndex((c) => c.id === webFor) ?? -1;

  useEffect(() => {
    setPrefs({ lang });
  }, [lang]);

  return (
    <div className="room">
      <TopBar lang={lang} />
      <Banners lang={lang} />
      <div className="room-main">
        <div className="stage">
          <Board lang={lang} />
          <Composer lang={lang} />
        </div>
        {webIndex >= 0 && <WebPanel key={webFor} card={room!.cards[webIndex]} number={webIndex + 1} lang={lang} close={closeWeb} />}
        {panel && <SidePanel lang={lang} tab={panel} setTab={setPanel} close={() => setPanel(null)} />}
        {debug && <DebugPanel lang={lang} />}
        <Toast lang={lang} />
      </div>
      <Dock lang={lang} panel={panel} openPanel={setPanel} onLeave={onLeave} />
      {ended && (
        <div className="overlay" role="alertdialog" aria-label={t(`ended_${ended}`)}>
          <div>
            <p data-testid="ended">{t(`ended_${ended}`)}</p>
            <button type="button" className="btn primary" onClick={onLeave}>{t('go_home')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
