import { useEffect, useState } from 'react';
import { normalizeRoomCode } from '../../shared/roomCode';
import { StarField } from './components/StarField';
import { translator } from './i18n';
import { session } from './net/session';
import { useSession } from './net/useSession';
import { usePrefs } from './prefs';
import { Entry } from './screens/Entry';
import { Home } from './screens/Home';
import { Projector } from './screens/Projector';
import { Room } from './screens/Room';
import { SoloScreen } from './solo/SoloScreen';

function parsePath(): { roomId: string | null; screen: boolean; solo?: boolean } {
  if (/^\/solo\/?$/.test(location.pathname)) return { roomId: null, screen: false, solo: true };
  const match = /^\/r\/([^/]+)(\/screen)?\/?$/.exec(location.pathname);
  if (!match) return { roomId: null, screen: false };
  const raw = decodeURIComponent(match[1]);
  return { roomId: normalizeRoomCode(raw) ?? raw, screen: Boolean(match[2]) };
}

export function App() {
  return <><StarField /><Screen /></>;
}

function Screen() {
  const { lang } = usePrefs();
  const state = useSession();
  const [path, setPath] = useState(parsePath);
  const [mode, setMode] = useState<'create' | 'join' | null>(() => (parsePath().roomId ? 'join' : null));

  useEffect(() => {
    const onPop = () => {
      const next = parsePath();
      if (session.state.room && next.roomId !== session.state.room.id) session.leave();
      setPath(next);
      setMode(next.roomId ? 'join' : null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // A refresh inside a meeting brings the same person back.
  useEffect(() => {
    if (path.screen && path.roomId) session.watch(path.roomId);
    else if (path.roomId) session.resume(path.roomId);
  }, [path]);

  const goHome = () => {
    history.pushState(null, '', `/${location.search}`);
    setPath(parsePath());
    setMode(null);
    session.clearJoinError();
  };

  const openSolo = () => {
    history.pushState(null, '', `/solo${location.search}`);
    setPath(parsePath());
  };

  if (path.solo) return <SoloScreen onLeave={goHome} />;
  if (path.screen) return <Projector />;
  if (state.room && state.you) {
    return <Room onLeave={() => { session.leave(); setPath(parsePath()); setMode(null); }} />;
  }
  if (path.roomId && state.joining && sessionStorage.getItem(`starboard.token.${path.roomId}`)) {
    return <main className="entry"><p role="status">{translator(lang)('connecting')}</p></main>;
  }
  if (mode) return <Entry mode={mode} roomId={path.roomId ?? ''} back={goHome} />;
  return (
    <Home
      choose={(next) => { session.clearJoinError(); setMode(next); }}
      openSolo={openSolo}
      notice={state.notice?.key === 'room_gone' ? translator(lang)('room_gone') : null}
    />
  );
}
