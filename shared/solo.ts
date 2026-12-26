// Solo mode: one person listens to a class, and speech becomes cards and a whiteboard page.
// First written by cythalune in Python; the rules and numbers are the same here.
import type { UiLang } from './languages';

export type Both = Record<UiLang, string>;

/** One point the AI heard. Texts are in both languages, except the words as they were spoken. */
export interface HeardCard {
  original: string;
  en: string;
  vi: string;
  important: boolean;
  /** Due within about 24 hours, or the speaker says it is pressing. */
  urgent: boolean;
  action: Both;
  when: Both;
  where: string;
  /** YYYY-MM-DDTHH:MM, YYYY-MM-DD, or empty when no exact day was said. */
  start: string;
}

export interface SoloCard extends HeardCard {
  id: string;
  time: string;
  times: number;
  /** The date was different when this point was said before. */
  changed: boolean;
}

/** One stretch of what was heard, or a note the student typed. */
export interface TalkEntry {
  time: string;
  text: string;
  mine: boolean;
}

export type Diagram = 'none' | 'steps' | 'tree' | 'bars';

export interface DiagramItem {
  label: Both;
  note: Both | null;
  value: number;
  /** For a tree: number of the item above, counting from 1, or 0 for a main branch. */
  parent: number;
}

export interface SoloBoard {
  title: Both;
  sections: { heading: Both; points: Both[] }[];
  diagram: Diagram;
  diagramTitle: Both;
  unit: string;
  items: DiagramItem[];
}

export interface KnownCard {
  number: number;
  en: string;
  action: string;
  when: string;
  where: string;
  start: string;
}

export interface CardsAnswer {
  heard: string;
  /** sameAs is the number of a known card, or 0. */
  cards: (HeardCard & { sameAs: number })[];
}

export interface BoardNotes {
  cards: { point: string; action: string; when: string; where: string; important: boolean }[];
  heard: string[];
}

export type SoloError = 'no_key' | 'rate_limit' | 'busy' | 'bad_request';

/** The AI compares new speech with this many cards. */
export const KNOWN_CARDS = 20;

// ---------- Listening ----------

export const RATE = 16000;
/** Samples in one chunk from the speech detector: 0.032 seconds. */
export const SIZE = 512;
export const STEP = SIZE / RATE;
/** Never keep more than this many seconds of speech. */
export const KEEP = 60;
/** How sure the detector must be that it hears a voice, 0 to 1. */
export const SURE = 0.6;
/** Seconds of voice that count as speech. One word is enough, a door is not. */
export const SHORTEST = 0.3;
const CHUNKS_BEFORE = 10;

/** Speech that is not explained yet. Silence is left out. */
export class SpeechMemory {
  private chunks: Float32Array[] = [];
  /** The last 0.3 s of silence, so that first words are not cut. */
  private before: Float32Array[] = [];
  /** Seconds of real voice inside the memory. */
  private voice = 0;
  /** Seconds since the last voice. */
  private quiet = 99;

  hear(talking: boolean, chunk: Float32Array, busy: boolean): void {
    if (talking) {
      this.quiet = 0;
      this.voice += STEP;
    } else this.quiet += STEP;
    if (this.quiet < 1) {
      // Speech, or a short pause between words.
      this.chunks.push(...this.before, chunk);
      this.before = [];
      while (this.chunks.length * STEP > KEEP) this.chunks.shift();
      return;
    }
    this.before.push(chunk);
    if (this.before.length > CHUNKS_BEFORE) this.before.shift();
    // Only a short noise: forget it.
    if (this.quiet > 4 && !this.hasSpeech && !busy) this.clear();
  }

  get talking(): boolean {
    return this.quiet < 1;
  }

  get hasSpeech(): boolean {
    return this.voice >= SHORTEST;
  }

  get seconds(): number {
    return this.chunks.length * STEP;
  }

  /** True at a natural pause, so that sentences are not cut in half. */
  get ready(): boolean {
    if (!this.hasSpeech) return false;
    return this.quiet > 4 || (this.quiet > 0.6 && this.seconds > 15) || this.seconds > 40;
  }

  /** What to send now. The memory keeps it until `done` is called, so nothing is lost when sending fails. */
  take(): { chunks: Float32Array[]; done: () => void } {
    const chunks = [...this.chunks];
    const voice = this.voice;
    return {
      chunks,
      done: () => {
        const sent = new Set(chunks);
        this.chunks = this.chunks.filter((c) => !sent.has(c));
        this.voice = Math.max(0, this.voice - voice);
      },
    };
  }

  private clear(): void {
    this.chunks = [];
    this.voice = 0;
  }
}

// ---------- Cards ----------

/** The same point was said again: one card, with the newest details. */
export function mergeCard(old: SoloCard, heard: HeardCard, time: string): SoloCard {
  // A new time replaces the old date too.
  const start = heard.when.en ? heard.start : old.start;
  return {
    ...heard,
    id: old.id,
    time,
    start,
    action: heard.action.en ? heard.action : old.action,
    when: heard.when.en ? heard.when : old.when,
    where: heard.where || old.where,
    important: heard.important || old.important,
    // A new time also replaces how pressing it was.
    urgent: heard.urgent || (!heard.when.en && old.urgent),
    times: old.times + 1,
    changed: Boolean(old.start && start && start !== old.start),
  };
}

/** Puts the newest points on top, the most important of them first. `known` is the list the AI was given. */
export function addCards(cards: SoloCard[], known: SoloCard[], answer: CardsAnswer, time: string, newId: () => string) {
  let next = cards;
  let added = 0;
  let updated = 0;
  for (const { sameAs, ...heard } of [...answer.cards].reverse()) {
    const old = next.find((c) => c.id === known[sameAs - 1]?.id);
    if (old) {
      next = [mergeCard(old, heard, time), ...next.filter((c) => c !== old)];
      updated++;
    } else {
      next = [{ ...heard, id: newId(), time, times: 1, changed: false }, ...next];
      added++;
    }
  }
  return { cards: next, added, updated };
}

export const toKnown = (cards: SoloCard[]): KnownCard[] =>
  cards.slice(0, KNOWN_CARDS).map((c, i) => ({ number: i + 1, en: c.en, action: c.action.en, when: c.when.en, where: c.where, start: c.start }));

// ---------- Whiteboard ----------

export const boardNotes = (cards: SoloCard[], talk: TalkEntry[]): BoardNotes => ({
  cards: cards.map((c) => ({ point: c.en, action: c.action.en, when: c.when.en, where: c.where, important: c.important })),
  heard: talk.map((t) => (t.mine ? "Student's own note: " : '') + t.text),
});

/** Fixes diagrams that could not be drawn, and drops headings with nothing under them. */
export function cleanBoard(board: SoloBoard): SoloBoard {
  const items = board.items.map((item, i) => ({
    ...item,
    // A branch must hang from an earlier item.
    parent: Number.isInteger(item.parent) && item.parent >= 0 && item.parent <= i ? item.parent : 0,
    value: Math.max(0, item.value),
  }));
  const empty = items.length === 0 || (board.diagram === 'bars' && !items.some((i) => i.value > 0));
  return { ...board, items, sections: board.sections.filter((s) => s.points.length > 0), diagram: empty ? 'none' : board.diagram };
}

export const barValue = (item: DiagramItem, unit: string): string => `${item.value}${unit === '%' ? '%' : unit && ` ${unit}`}`;

/** Plain formatted text, ready to paste into Notion, Google Docs or a chat. */
export function boardMarkdown(board: SoloBoard, lang: UiLang): string {
  const lines = [`# ${board.title[lang]}`];
  if (board.diagram !== 'none') {
    lines.push('', `## ${board.diagramTitle[lang]}`);
    const depth = [-1];
    board.items.forEach((item, i) => {
      depth.push(depth[item.parent] + 1);
      const mark = board.diagram === 'steps' ? `${i + 1}. ` : `${'  '.repeat(board.diagram === 'tree' ? depth[i + 1] : 0)}- `;
      const value = board.diagram === 'bars' ? `: ${barValue(item, board.unit)}` : '';
      lines.push(mark + item.label[lang] + value + (item.note?.[lang] ? ` (${item.note[lang]})` : ''));
    });
  }
  for (const section of board.sections) lines.push('', `## ${section.heading[lang]}`, ...section.points.map((p) => `- ${p[lang]}`));
  return lines.join('\n');
}
