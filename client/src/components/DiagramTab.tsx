// Charts of the meeting: how many people are behind each idea, and a drawing of the whole talk made by the AI.
import { useState } from 'react';
import { textIn, uiLang, type Lang } from '../../../shared/languages';
import type { BoardNotes, SoloBoard } from '../../../shared/solo';
import type { RoomSnapshot } from '../../../shared/types';
import { standing } from '../../../shared/votes';
import type { T } from '../i18n';
import { useSession } from '../net/useSession';
import { Sheet } from '../solo/Sheet';
import '../solo/solo.css';
import { PollIcon } from './icons';

/** Kept while the page is open, so that switching tabs does not draw it again. */
const drawn = new Map<string, SoloBoard>();

const notes = (room: RoomSnapshot): BoardNotes => ({
  cards: room.cards.filter((c) => !c.tone.attack).slice(-200)
    .map((c) => ({ point: `${c.authorName}: ${c.textEn || c.text}`.slice(0, 500), action: '', when: c.start, where: '', important: c.important })),
  heard: room.messages.filter((m) => !m.tone.attack).slice(-100).map((m) => `${m.authorName}: ${m.textEn || m.text}`),
});

function VoteChart({ room, t, lang }: { room: RoomSnapshot; t: T; lang: Lang }) {
  const people = Math.max(1, room.participants.filter((p) => p.online).length);
  const rows = room.cards.filter((c) => !c.question && !c.tone.attack)
    .map((c) => ({ id: c.id, label: textIn(c.title, lang) || textIn(c, lang) || c.text, ...standing([c.id], room.cards, room.messages, room.links, people) }))
    .sort((a, b) => b.yes.size - b.no.size - (a.yes.size - a.no.size)).slice(0, 6);
  const most = Math.max(people, ...rows.map((r) => r.yes.size + r.no.size));
  return (
    <ul className="vote-chart" data-testid="vote-chart">
      {rows.map(({ id, label, yes, no }) => (
        <li key={id}>
          <button type="button" dir="auto" onClick={() => window.dispatchEvent(new CustomEvent('starboard:focus', { detail: id }))}>{label}</button>
          <span className="vote-bar" role="img" aria-label={`${t('vote_yes')} ${yes.size}, ${t('vote_no')} ${no.size}`}>
            {yes.size > 0 && <i className="yes" style={{ width: `${(yes.size / most) * 100}%` }}>{yes.size}</i>}
            {no.size > 0 && <i className="no" style={{ width: `${(no.size / most) * 100}%` }}>{no.size}</i>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DiagramTab({ t, lang }: { t: T; lang: Lang }) {
  const { room } = useSession();
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle');
  if (!room) return null;
  if (room.cards.length === 0) return <div className="panel-scroll"><p className="muted">{t('diagram_empty')}</p></div>;
  const board = drawn.get(room.id);
  const draw = async () => {
    setState('working');
    try {
      const response = await fetch('/api/board', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(notes(room)) });
      if (!response.ok) throw new Error(String(response.status));
      drawn.set(room.id, (await response.json()) as SoloBoard);
      setState('idle');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="panel-scroll">
      <h3 className="diagram-title"><PollIcon size={19} /> {t('vote_chart')}</h3>
      <VoteChart room={room} t={t} lang={lang} />
      <p className="vote-key"><span className="yes">{t('vote_yes')}</span><span className="no">{t('vote_no')}</span></p>
      <div className="update-bar">
        <h3 className="diagram-title">{t('meeting_drawing')}</h3>
        <button type="button" className="btn small" disabled={state === 'working'} onClick={() => void draw()}>
          {t(state === 'working' ? 'drawing' : board ? 'draw_again' : 'draw')}
        </button>
      </div>
      {state === 'failed' && <p className="problem" role="alert">{t('draw_failed')}</p>}
      {board ? <Sheet board={board} lang={uiLang(lang)} /> : <p className="muted">{t('draw_hint')}</p>}
    </div>
  );
}
