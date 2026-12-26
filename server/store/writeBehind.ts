// Saves changes in the background. The live meeting never waits for the database.
import type { Card, Link, Message, Topic } from '../../shared/types';
import type { Room, SavedPerson, SavedRoom } from '../room/room';
import type { DocumentBackend, RoomStore } from './types';

const MAX_PENDING = 5000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Database did not answer in time')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export class WriteBehindStore implements RoomStore {
  readonly kind = 'firestore' as const;
  ok = true;
  /** Latest value per document path; null means delete. */
  private readonly pending = new Map<string, object | null>();
  private readonly listeners = new Set<(ok: boolean) => void>();
  private timer?: NodeJS.Timeout;
  private running: Promise<void> | null = null;
  private failures = 0;

  constructor(
    private readonly backend: DocumentBackend,
    private readonly delayMs = 500,
    private readonly timeoutMs = 8000,
  ) {}

  onStatus(listener: (ok: boolean) => void): void {
    this.listeners.add(listener);
  }

  private status(ok: boolean): void {
    if (ok === this.ok) return;
    this.ok = ok;
    for (const listener of this.listeners) listener(ok);
  }

  private queue(path: string, data: object | null): void {
    this.pending.delete(path);
    this.pending.set(path, data && structuredClone(data));
    if (this.pending.size > MAX_PENDING) this.pending.delete(this.pending.keys().next().value!);
    this.schedule(this.delayMs);
  }

  private schedule(delay: number): void {
    if (this.timer || this.running) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, delay);
    this.timer.unref();
  }

  flush(): Promise<void> {
    this.running ??= this.drain().finally(() => {
      this.running = null;
      if (this.pending.size) this.schedule(Math.min(30000, this.delayMs * 2 ** this.failures));
    });
    return this.running;
  }

  private async drain(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const batch = [...this.pending];
    this.pending.clear();
    let failed: Error | null = null;
    for (let i = 0; i < batch.length; i += 20) {
      await Promise.all(
        batch.slice(i, i + 20).map(async ([path, data]) => {
          try {
            if (failed) throw failed;
            await withTimeout(data ? this.backend.set(path, data) : this.backend.delete(path), this.timeoutMs);
          } catch (error) {
            failed = error as Error;
            // Retry later unless a newer value is already waiting.
            if (!this.pending.has(path)) this.pending.set(path, data);
          }
        }),
      );
    }
    if (failed) {
      this.failures = Math.min(8, this.failures + 1);
      console.warn(`[storage] saving failed, will retry: ${(failed as Error).message.slice(0, 200)}`);
      this.status(false);
    } else {
      this.failures = 0;
      this.status(true);
    }
  }

  async load(roomId: string): Promise<SavedRoom | null> {
    const base = `rooms/${roomId}`;
    try {
      const meta = await withTimeout(this.backend.get(base), this.timeoutMs / 2);
      if (!meta) return null;
      const [participants, topics, cards, links, messages] = await withTimeout(
        Promise.all(['participants', 'topics', 'cards', 'links', 'messages'].map((name) => this.backend.list(`${base}/${name}`))),
        this.timeoutMs,
      );
      this.status(true);
      return { ...meta, id: roomId, participants, topics, cards, links, messages } as unknown as SavedRoom;
    } catch (error) {
      console.warn(`[storage] loading failed: ${(error as Error).message.slice(0, 200)}`);
      this.status(false);
      throw error;
    }
  }

  room(room: Room): void {
    const { createdAt, voiceMode, voiceTransport, terms } = room;
    this.queue(`rooms/${room.id}`, { createdAt, voiceMode, voiceTransport, terms, unlinked: [...room.unlinked], polls: [...room.polls.values()] });
  }
  participant(roomId: string, person: SavedPerson): void {
    this.queue(`rooms/${roomId}/participants/${person.id}`, person);
  }
  participantRemoved(roomId: string, personId: string): void {
    this.queue(`rooms/${roomId}/participants/${personId}`, null);
  }
  topic(roomId: string, topic: Topic): void {
    this.queue(`rooms/${roomId}/topics/${topic.id}`, topic);
  }
  topicRemoved(roomId: string, topicId: string): void {
    this.queue(`rooms/${roomId}/topics/${topicId}`, null);
  }
  card(roomId: string, card: Card): void {
    this.queue(`rooms/${roomId}/cards/${card.id}`, card);
  }
  link(roomId: string, link: Link): void {
    this.queue(`rooms/${roomId}/links/${link.id}`, link);
  }
  cardRemoved(roomId: string, cardId: string): void {
    this.queue(`rooms/${roomId}/cards/${cardId}`, null);
  }
  messageRemoved(roomId: string, messageId: string): void {
    this.queue(`rooms/${roomId}/messages/${messageId}`, null);
  }
  linkRemoved(roomId: string, linkId: string): void {
    this.queue(`rooms/${roomId}/links/${linkId}`, null);
  }
  message(roomId: string, message: Message): void {
    this.queue(`rooms/${roomId}/messages/${message.id}`, message);
  }
}
