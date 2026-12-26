import { useSyncExternalStore } from 'react';
import type { Texts } from '../../../shared/languages';
import { masker, type Tone } from '../../../shared/rude';
import type { Poll, RoomSnapshot } from '../../../shared/types';
import { usePrefs } from '../prefs';
import { session, type State } from './session';

const usual = masker([]);
const kept = new WeakMap<object, { words: string; value: object }>();
/** The same object gives the same cleaned object, so nothing on the screen is drawn again without a reason. */
function keep<T extends object>(source: T, words: string, make: () => T): T {
  const old = kept.get(source);
  if (old?.words === words) return old.value as T;
  const value = make();
  kept.set(source, { words, value });
  return value;
}

/** What the screen shows when the word filter is on. The session itself keeps the words as they were written. */
function clean(state: State): State {
  const { room } = state;
  if (!room) return state;
  const found = [...new Set([...room.cards, ...room.messages].flatMap((e) => e.tone.rude))];
  const key = found.join('\n');
  // Topics, notes and polls repeat words from any idea. An idea itself is judged by its own words only.
  const everywhere = masker(found);
  const own = (e: { tone: Tone }) => (e.tone.rude.length ? masker(e.tone.rude) : usual);
  const texts = <T extends Texts>(t: T, mask = everywhere): T => ({
    ...t, textVi: mask(t.textVi), textEn: mask(t.textEn),
    more: Object.fromEntries(Object.entries(t.more).map(([lang, text]) => [lang, mask(text)])),
  });
  const said = <T extends Texts & { text: string }>(t: T, mask = everywhere): T => ({ ...texts(t, mask), text: mask(t.text) });
  const poll = (p: Poll): Poll => ({ ...p, question: said(p.question), options: p.options.map((o) => said(o)) });
  const cleaned: RoomSnapshot = {
    ...room,
    topics: keep(room.topics, key, () => room.topics.map((t) => ({ ...t, title: texts(t.title) }))),
    cards: keep(room.cards, key, () => room.cards.map((c) => keep(c, '', () => ({ ...said(c, own(c)), title: texts(c.title, own(c)), choices: c.choices.map((o) => texts(o, own(c))) })))),
    messages: keep(room.messages, key, () => room.messages.map((m) => keep(m, '', () => said(m, own(m))))),
    polls: keep(room.polls, key, () => room.polls.map(poll)),
    summary: keep(room.summary, key, () => {
      const { data } = room.summary;
      return data ? { ...room.summary, data: {
        overview: texts(data.overview), ideas: data.ideas.map((i) => texts(i)), proposals: data.proposals.map((i) => texts(i)), disagreements: data.disagreements.map((i) => texts(i)), tasks: data.tasks.map((i) => texts(i)),
      } } : room.summary;
    }),
  };
  const captions = Object.keys(state.captions).length
    ? keep(state.captions, key, () => Object.fromEntries(Object.entries(state.captions).map(([id, c]) => [id, { ...c, text: usual(c.text) }])))
    : state.captions;
  return { ...state, room: cleaned, captions };
}

let last: { from: State; to: State } | null = null;

export function useSession(): State {
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  const { filter } = usePrefs();
  if (!filter) return state;
  if (last?.from !== state) last = { from: state, to: clean(state) };
  return last.to;
}
