// The server's in-memory state of one meeting. The server assigns ids, order and topics.
import { randomBytes, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ServerMessage } from '../../shared/protocol';
import {
  MAX_PEOPLE, type Card, type Lang, type Link, type Message, type Poll,
  type Participant, type RoomSnapshot, type Summary, type SummaryItem, type Texts, type Topic, type VoiceMode, type VoiceTransportKind,
} from '../../shared/types';
import type { Speaker } from '../speech/speaker';

/** The part of a participant that is saved, so the same person can come back. */
export interface SavedPerson {
  id: string;
  token: string;
  name: string;
  lang: Lang;
  country: string;
  color: number;
}

export interface Person extends Participant {
  token: string;
  socket: WebSocket | null;
  speaker: Speaker | null;
  micEnabled: boolean;
  turnId: string | null;
  captionAt: number;
  captionTimer?: NodeJS.Timeout;
  turnLimit?: NodeJS.Timeout;
  idleTimer?: NodeJS.Timeout;
}

export interface SavedRoom {
  id: string;
  createdAt: number;
  voiceMode: VoiceMode;
  voiceTransport: VoiceTransportKind;
  terms: string[];
  unlinked?: string[];
  polls?: Poll[];
  participants: SavedPerson[];
  topics: Topic[];
  cards: Card[];
  links: Link[];
  messages: Message[];
}

/** Told about every change, so a store can save it behind the live meeting. */
export interface RoomObserver {
  room(room: Room): void;
  participant(roomId: string, person: SavedPerson): void;
  participantRemoved(roomId: string, personId: string): void;
  topic(roomId: string, topic: Topic): void;
  topicRemoved(roomId: string, topicId: string): void;
  card(roomId: string, card: Card): void;
  cardRemoved(roomId: string, cardId: string): void;
  messageRemoved(roomId: string, messageId: string): void;
  link(roomId: string, link: Link): void;
  linkRemoved(roomId: string, linkId: string): void;
  message(roomId: string, message: Message): void;
}

export function send(socket: WebSocket | null, message: ServerMessage): void {
  if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

export const savedPerson = ({ id, token, name, lang, country, color }: SavedPerson): SavedPerson => ({
  id, token, name, lang, country, color,
});

export class Room {
  voiceMode: VoiceMode = 'same_room';
  createdAt = Date.now();
  readonly people = new Map<string, Person>();
  readonly topics = new Map<string, Topic>();
  readonly cards = new Map<string, Card>();
  readonly links = new Map<string, Link>();
  readonly messages: Message[] = [];
  readonly polls = new Map<string, Poll>();
  readonly watchers = new Set<WebSocket>();
  summary: Summary = { status: 'idle', error: null, data: null };
  emptySince: number | null = Date.now();
  private sequence = 0;
  /** Cards are filed one after another, so two of them never open the same topic twice. */
  filing: Promise<void> = Promise.resolve();
  /** Pairs of entries that someone separated in the idea tree and that have no link on the board. */
  readonly unlinked = new Set<string>();
  /** New cards and messages since the last notes. */
  unsummarised = 0;
  notesTimer?: NodeJS.Timeout;
  fillTimer?: NodeJS.Timeout;
  isFilling = false;

  constructor(
    readonly id: string,
    readonly terms: string[],
    public voiceTransport: VoiceTransportKind,
    private readonly observer: RoomObserver,
  ) {}

  static restore(saved: SavedRoom, voiceTransport: VoiceTransportKind, observer: RoomObserver): Room {
    const room = new Room(saved.id, saved.terms, saved.voiceTransport === 'mesh' ? 'mesh' : voiceTransport, observer);
    room.createdAt = saved.createdAt;
    room.voiceMode = saved.voiceMode;
    for (const p of saved.participants) room.people.set(p.id, newPerson({ ...p, country: p.country ?? '' }));
    for (const c of [...saved.cards].sort((a, b) => a.createdAt - b.createdAt)) {
      // Work that was in progress when the server stopped can be retried by hand.
      if (c.status === 'translating') c.status = 'error';
      // Meetings saved by an earlier version lack the newer fields.
      room.cards.set(c.id, { ...withTexts(c), title: withTitle(c), country: c.country ?? '', attachment: c.attachment ?? null, suggestions: c.suggestions ?? [], googleQuery: c.googleQuery ?? '', question: c.question ?? false,
        important: c.important ?? false, urgent: c.urgent ?? false, start: c.start ?? '', marksPicked: c.marksPicked ?? false, choices: c.choices ?? [], votes: c.votes ?? {}, tone: c.tone ?? { rude: [], attack: false } });
    }
    for (const t of saved.topics ?? []) room.topics.set(t.id, { ...t, title: withTitle(t) });
    for (const l of saved.links) room.links.set(l.id, l);
    room.messages.push(...[...saved.messages].sort((a, b) => a.createdAt - b.createdAt).map((m) => ({ ...withTexts(m), country: m.country ?? '', votes: m.votes ?? {}, tone: m.tone ?? { rude: [], attack: false } })));
    for (const m of room.messages) {
      if (m.status === 'translating') m.status = 'error';
      m.revision ??= 1;
    }
    for (const poll of saved.polls ?? []) room.polls.set(poll.id, poll);
    for (const pair of saved.unlinked ?? []) room.unlinked.add(pair);
    return room;
  }

  broadcast(message: ServerMessage, except?: WebSocket | null): void {
    for (const person of this.people.values()) if (person.socket !== except) send(person.socket, message);
    for (const watcher of this.watchers) send(watcher, message);
  }

  publicPeople(): Participant[] {
    return [...this.people.values()].map(({ id, name, lang, country, color, seq, online, speaking, handAt }) => ({
      id, name, lang, country, color, seq, online, speaking, handAt,
    }));
  }

  broadcastPeople(): void {
    this.broadcast({ type: 'participants', participants: this.publicPeople() });
  }

  setCard(card: Card): void {
    this.cards.set(card.id, card);
    this.changedCard(card);
  }

  /** Work on a card that has been deleted meanwhile changes nothing. */
  changedCard(card: Card): void {
    if (!this.cards.has(card.id)) return;
    this.observer.card(this.id, card);
    this.broadcast({ type: 'card', card });
  }

  addTopic(title: Texts): Topic {
    const last = Math.max(0, ...[...this.topics.values()].map((t) => t.createdAt));
    const topic = { id: randomUUID(), title: structuredClone(title), createdAt: Math.max(Date.now(), last + 1) };
    this.topics.set(topic.id, topic);
    this.observer.topic(this.id, topic);
    this.broadcastTopics();
    return topic;
  }

  /** Moves a card and drops the topic it leaves empty. */
  fileCard(card: Card, topicId: string): void {
    const left = card.topicId;
    if (left === topicId) return;
    card.topicId = topicId;
    this.changedCard(card);
    if (left) this.dropEmptyTopic(left);
  }

  private dropEmptyTopic(id: string): void {
    if ([...this.cards.values()].some((c) => c.topicId === id)) return;
    this.topics.delete(id);
    this.observer.topicRemoved(this.id, id);
    this.broadcastTopics();
  }

  /** Takes a card or a chat message away, with everything that hangs on it. */
  remove(id: string): void {
    const card = this.cards.get(id);
    const index = this.messages.findIndex((m) => m.id === id);
    if (card) {
      this.cards.delete(id);
      this.observer.cardRemoved(this.id, id);
      const gone = new Set([id]);
      for (const link of [...this.links.values()]) {
        if (link.a !== id && link.b !== id) continue;
        gone.add(link.id);
        this.deleteLink(link.id);
      }
      this.broadcastLinks();
      const about = [...this.polls.values()].filter((p) => p.source && gone.has(p.source));
      for (const poll of about) this.polls.delete(poll.id);
      if (about.length) this.changedPolls();
      if (card.topicId) this.dropEmptyTopic(card.topicId);
    } else if (index >= 0) {
      this.messages.splice(index, 1);
      this.observer.messageRemoved(this.id, id);
    } else return;
    this.broadcast({ type: 'removed', id });
    const { data } = this.summary;
    if (!data) return;
    const left = <T extends SummaryItem>(items: T[]): T[] =>
      items.map((i) => ({ ...i, sourceIds: i.sourceIds.filter((s) => s !== id) })).filter((i, k) => i.sourceIds.length > 0 || items[k].sourceIds.length === 0);
    this.summary = { ...this.summary, data: {
      ...data, proposals: left(data.proposals), disagreements: left(data.disagreements), tasks: left(data.tasks),
      ideas: data.ideas.filter((i) => i.id !== id).map((i) => (i.parentId === id ? { ...i, parentId: null } : i)),
    } };
    this.changedSummary();
  }

  changedTopics(): void {
    for (const topic of this.topics.values()) this.observer.topic(this.id, topic);
    this.broadcastTopics();
  }

  changedPolls(): void {
    this.observer.room(this);
    this.broadcast({ type: 'polls', polls: [...this.polls.values()] });
  }

  changedSummary(): void {
    this.broadcast({ type: 'summary', summary: this.summary });
  }

  broadcastTopics(): void {
    this.broadcast({ type: 'topics', topics: [...this.topics.values()] });
  }

  setLink(link: Link): void {
    this.links.set(link.id, link);
    this.observer.link(this.id, link);
  }

  deleteLink(id: string): void {
    this.links.delete(id);
    this.observer.linkRemoved(this.id, id);
  }

  broadcastLinks(): void {
    this.broadcast({ type: 'links', links: [...this.links.values()] });
  }

  changedMessage(message: Message): void {
    if (!this.messages.includes(message)) return;
    this.observer.message(this.id, message);
    this.broadcast({ type: 'message', message });
  }

  changedSettings(): void {
    this.observer.room(this);
  }

  changedPerson(person: Person): void {
    this.observer.participant(this.id, savedPerson(person));
  }

  snapshot(): RoomSnapshot {
    return {
      id: this.id,
      voiceMode: this.voiceMode,
      voiceTransport: this.voiceTransport,
      terms: this.terms,
      participants: this.publicPeople(),
      topics: [...this.topics.values()],
      cards: [...this.cards.values()],
      links: [...this.links.values()],
      messages: this.messages,
      polls: [...this.polls.values()],
      summary: this.summary,
    };
  }

  nextSequence(): number {
    return ++this.sequence;
  }

  isFull(): boolean {
    return [...this.people.values()].filter((p) => p.online).length >= MAX_PEOPLE;
  }

  addPerson(name: string, lang: Lang, country: string): Person {
    // Someone who has been offline for a while gives up the seat if the room has no free colour.
    if (this.people.size >= MAX_PEOPLE * 2) {
      const gone = [...this.people.values()].find((p) => !p.online);
      if (gone) this.removePerson(gone.id);
    }
    const present = [...this.people.values()];
    const lowestFree = (used: Set<number>) => {
      let n = 0;
      while (used.has(n)) n++;
      return n;
    };
    const colors = new Set(present.filter((p) => p.online).map((p) => p.color));
    for (const p of present) if (colors.size < MAX_PEOPLE - 1) colors.add(p.color);
    const person = newPerson({
      id: randomUUID(), token: randomBytes(24).toString('base64url'), name, lang, country,
      color: lowestFree(colors) % MAX_PEOPLE,
    });
    this.people.set(person.id, person);
    this.changedPerson(person);
    return person;
  }

  removePerson(id: string, forget = true): void {
    const person = this.people.get(id);
    if (!person) return;
    clearTimeout(person.captionTimer);
    clearTimeout(person.turnLimit);
    clearTimeout(person.idleTimer);
    person.speaker?.dispose();
    this.people.delete(id);
    if (forget) this.observer.participantRemoved(this.id, id);
  }
}

/** Meetings saved by an earlier version had two languages only. */
const withTexts = <T extends Texts>(saved: T): T => ({ ...saved, more: saved.more ?? {} });
const withTitle = (saved: { title?: Texts; titleVi?: string; titleEn?: string }): Texts =>
  saved.title ?? { textVi: saved.titleVi ?? '', textEn: saved.titleEn ?? '', more: {} };

function newPerson(saved: SavedPerson): Person {
  return {
    ...saved, seq: 0, online: false, speaking: false, handAt: null,
    socket: null, speaker: null, micEnabled: false, turnId: null, captionAt: 0,
  };
}
