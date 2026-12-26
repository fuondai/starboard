// Votes between options, on the board. Anyone starts one, or accepts one that the app suggests.
import { randomUUID } from 'node:crypto';
import type { Texts } from '../../shared/languages';
import { currentTopicId } from '../../shared/layout';
import type { Poll, Wording } from '../../shared/types';
import type { Provider } from '../ai/types';
import { heading } from './content';
import { otherLangs, type Fill } from './fill';
import type { Person, Room } from './room';

const MAX_POLLS = 50;

const wording = (texts: Texts): Wording => ({ text: texts.textEn, ...structuredClone(texts) });

export class Polls {
  constructor(private readonly provider: Provider, private readonly fill: Fill) {}

  create(room: Room, author: Person, question: string, options: string[]): void {
    const open = (text: string): Wording => ({ text, textVi: '', textEn: '', more: {} });
    const poll = this.add(room, author, null, currentTopicId([...room.cards.values()]), open(question), options.map(open));
    if (poll) void this.translate(room, poll);
  }

  /** About a disagreement: which of the two ideas? About a question: which of the answers? */
  start(room: Room, author: Person, source: string): void {
    if ([...room.polls.values()].some((p) => p.source === source)) return;
    const link = room.links.get(source);
    if (link) {
      const [a, b] = [room.cards.get(link.a), room.cards.get(link.b)];
      if (!a || !b) return;
      const topic = b.topicId ? room.topics.get(b.topicId) : undefined;
      this.add(room, author, source, b.topicId, wording(topic?.title ?? heading(b)), [wording(heading(a)), wording(heading(b))]);
      return;
    }
    const card = room.cards.get(source);
    if (card && card.choices.length >= 2) this.add(room, author, source, card.topicId, { ...structuredClone({ textVi: card.textVi, textEn: card.textEn, more: card.more }), text: card.text }, card.choices.map(wording));
  }

  private add(room: Room, author: Person, source: string | null, topicId: string | null, question: Wording, options: Wording[]): Poll | null {
    if (room.polls.size >= MAX_POLLS) return null;
    const poll: Poll = {
      id: randomUUID(), source, topicId, authorId: author.id, authorName: author.name, color: author.color, country: author.country,
      question, options: options.map((o) => ({ ...o, id: randomUUID() })), votes: {}, closed: false, createdAt: Date.now(),
    };
    room.polls.set(poll.id, poll);
    room.changedPolls();
    this.fill.soon(room);
    return poll;
  }

  private async translate(room: Room, poll: Poll): Promise<void> {
    const texts = [poll.question, ...poll.options];
    const answer = await this.provider.translate(texts.map((t) => t.text), ['vi', 'en', ...otherLangs(room.people.values())]).catch((error) => {
      console.warn(`[polls] ${(error as Error).message}`);
      return [];
    });
    texts.forEach((t, i) => {
      const { vi, en, ...more } = answer[i] ?? {};
      Object.assign(t, { textVi: vi ?? t.text, textEn: en ?? t.text, more });
    });
    room.changedPolls();
    this.fill.soon(room);
  }

  vote(room: Room, pollId: string, personId: string, optionId: string | null): void {
    const poll = room.polls.get(pollId);
    if (!poll || poll.closed || (optionId && !poll.options.some((o) => o.id === optionId))) return;
    const { [personId]: _before, ...others } = poll.votes;
    poll.votes = optionId ? { ...others, [personId]: optionId } : others;
    room.changedPolls();
  }

  close(room: Room, pollId: string): void {
    const poll = room.polls.get(pollId);
    if (!poll || poll.closed) return;
    poll.closed = true;
    room.changedPolls();
  }
}
