// Writes what somebody in the room cannot read yet in their language: older ideas when a new language joins, topic titles and notes.
import type { Lang, Texts } from '../../shared/languages';
import type { Provider } from '../ai/types';
import { TIMING } from '../config';
import type { Person, Room } from './room';

/** So many texts are translated in one request. */
const BATCH = 40;

/** The languages of the people here, besides Vietnamese and English, which every text has. */
export const otherLangs = (people: Iterable<Person>): Lang[] =>
  [...new Set([...people].filter((p) => p.online).map((p) => p.lang))].filter((lang) => lang !== 'vi' && lang !== 'en');

interface Gap { texts: Texts; english: string; changed: () => void }

export class Fill {
  constructor(private readonly provider: Provider) {}

  /** Several changes at once, such as a card and its new topic, go into one request. */
  soon(room: Room, attempt = 0): void {
    clearTimeout(room.fillTimer);
    room.fillTimer = setTimeout(() => void this.run(room, attempt), attempt ? TIMING.retryMs[attempt - 1] : TIMING.fillQuietMs);
    room.fillTimer.unref();
  }

  private async run(room: Room, attempt: number): Promise<void> {
    const langs = otherLangs(room.people.values());
    if (this.provider.mode === 'none' || langs.length === 0) return;
    // Whatever changes meanwhile is picked up by the next round.
    if (room.isFilling) return this.soon(room, attempt);
    room.isFilling = true;
    const gaps = this.gaps(room, langs);
    const batch = gaps.slice(0, BATCH);
    try {
      if (batch.length === 0) return;
      const answer = await this.provider.translate(batch.map((g) => g.english), langs);
      const changed = new Set<() => void>();
      batch.forEach(({ texts, english, changed: tell }, i) => {
        // Edited meanwhile: the answer belongs to the old text.
        if (!answer[i] || texts.textEn !== english) return;
        texts.more = { ...answer[i], ...texts.more };
        changed.add(tell);
      });
      for (const tell of changed) tell();
      const left = this.gaps(room, langs).length;
      if (left > 0 && left < gaps.length) this.soon(room);
    } catch (error) {
      console.warn(`[languages] ${(error as Error).message}`);
      if (attempt < TIMING.retryMs.length) this.soon(room, attempt + 1);
    } finally {
      room.isFilling = false;
    }
  }

  /** The newest ideas come first, because the talk is about them. */
  private gaps(room: Room, langs: Lang[]): Gap[] {
    const found: Gap[] = [];
    const add = (texts: Texts | null, changed: () => void) => {
      if (texts?.textEn && langs.some((lang) => !texts.more[lang])) found.push({ texts, english: texts.textEn, changed });
    };
    const topics = () => room.changedTopics();
    for (const topic of room.topics.values()) add(topic.title, topics);
    for (const card of [...room.cards.values()].reverse()) {
      if (card.status !== 'ready') continue;
      const changed = () => room.changedCard(card);
      add(card, changed);
      add(card.title, changed);
      for (const choice of card.choices) add(choice, changed);
    }
    for (const message of room.messages.slice(-100).reverse()) if (message.status === 'ready') add(message, () => room.changedMessage(message));
    const polls = () => room.changedPolls();
    for (const poll of room.polls.values()) for (const texts of [poll.question, ...poll.options]) add(texts, polls);
    const { data } = room.summary;
    if (data) {
      const notes = () => room.changedSummary();
      for (const texts of [data.overview, ...data.proposals, ...data.disagreements, ...data.tasks, ...data.tasks.map((task) => task.deadline), ...data.ideas]) add(texts, notes);
    }
    return found;
  }
}
