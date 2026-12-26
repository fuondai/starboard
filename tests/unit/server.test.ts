// A real hub and real WebSocket clients, with a fake database: restart, outages and AI failures.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { FakeProvider } from '../../server/ai/fake';
import { noKeyProvider } from '../../server/ai/index';
import { AiError, type Provider } from '../../server/ai/types';
import { TIMING } from '../../server/config';
import { createHub } from '../../server/hub';
import { MemoryStore } from '../../server/store/memory';
import type { DocumentBackend, RoomStore } from '../../server/store/types';
import { WriteBehindStore } from '../../server/store/writeBehind';
import type { LiveKitVoice } from '../../server/voice/livekit';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';

class FakeDatabase implements DocumentBackend {
  readonly docs = new Map<string, Record<string, unknown>>();
  down: 'no' | 'error' | 'hang' = 'no';
  private async gate() {
    if (this.down === 'error') throw new Error('unavailable');
    if (this.down === 'hang') await new Promise(() => {});
  }
  async set(path: string, data: object) {
    await this.gate();
    this.docs.set(path, structuredClone(data) as Record<string, unknown>);
  }
  async delete(path: string) {
    await this.gate();
    this.docs.delete(path);
  }
  async get(path: string) {
    await this.gate();
    return this.docs.get(path) ?? null;
  }
  async list(path: string) {
    await this.gate();
    return [...this.docs].filter(([key]) => key.startsWith(`${path}/`)).map(([, value]) => structuredClone(value));
  }
}

const open: (() => void)[] = [];
afterEach(() => {
  while (open.length) open.pop()!();
});

async function serve(store: RoomStore, provider: Provider = new FakeProvider(), livekit: LiveKitVoice | null = null) {
  const server: Server = createServer();
  const hub = createHub({ provider, store, livekit });
  server.on('upgrade', (req, socket, head) => hub.upgrade(req, socket, head));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
  const sockets: WebSocket[] = [];
  const stop = () => {
    for (const s of sockets) s.terminate();
    server.close();
  };
  open.push(stop);
  const connect = async () => {
    const socket = new WebSocket(url);
    sockets.push(socket);
    const inbox: ServerMessage[] = [];
    socket.on('message', (data) => inbox.push(JSON.parse(String(data))));
    await new Promise((resolve) => socket.once('open', resolve));
    return {
      inbox,
      send: (message: ClientMessage | Record<string, unknown>) => socket.send(JSON.stringify(message)),
      async next<T extends ServerMessage['type']>(type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true) {
        for (let i = 0; i < 400; i++) {
          const found = inbox.find((m) => m.type === type && match(m as never));
          if (found) return found as Extract<ServerMessage, { type: T }>;
          await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error(`no ${type} message`);
      },
    };
  };
  return { connect, stop };
}

const create = { type: 'create', name: 'Linh', lang: 'vi', terms: ['MVP'], voiceMode: 'same_room' } as const;

describe('meeting server', () => {
  it('writes every idea in the language of each person in the room', async () => {
    const server = await serve(new WriteBehindStore(new FakeDatabase(), 5));
    const aru = await server.connect();
    aru.send({ ...create, name: 'Aruzhan', lang: 'kk', country: 'kz' });
    const welcome = await aru.next('welcome');
    expect(welcome.room.participants[0]).toMatchObject({ lang: 'kk', country: 'kz' });
    const said = 'Алдымен студенттерден сауалнама алуымыз керек';
    aru.send({ type: 'text_card', text: said });
    aru.send({ type: 'chat', text: said });
    const { card } = await aru.next('card', (m) => m.card.status === 'ready' && m.card.topicId !== null);
    // The Kazakh words never stand in for the English or the Vietnamese text.
    expect(card).toMatchObject({ sourceLang: 'kk', country: 'kz', textVi: `[VI] ${said}`, textEn: `[EN] ${said}` });
    expect(card.more).toEqual({ kk: said });
    // Someone who joins later gets the earlier ideas, the chat and the topics in their own language too.
    const maria = await server.connect();
    maria.send({ type: 'join', roomId: welcome.room.id, name: 'Maria', lang: 'fil', country: 'ph' });
    const later = await maria.next('card', (m) => Boolean(m.card.more.fil));
    expect(later.card.more).toEqual({ kk: said, fil: `[FIL] [EN] ${said}` });
    expect((await maria.next('message', (m) => Boolean(m.message.more.fil))).message.more.kk).toBe(said);
    expect((await maria.next('topics', (m) => Boolean(m.topics[0]?.title.more.fil))).topics[0].title.more.fil).toBe('[FIL] Other matters');
    maria.send({ type: 'text_card', text: 'We should build a website for that' });
    expect((await aru.next('card', (m) => m.card.authorName === 'Maria' && m.card.status === 'ready')).card.more.kk).toBe('[KK] We should build a website for that');
    maria.send({ type: 'set_country', country: 'vn' });
    await aru.next('participants', (m) => m.participants[1]?.country === 'vn');
  });

  it('keeps a meeting across a restart through the store', async () => {
    const database = new FakeDatabase();
    const store = new WriteBehindStore(database, 5);
    const first = await serve(store);
    const linh = await first.connect();
    linh.send(create);
    const welcome = await linh.next('welcome');
    linh.send({ type: 'text_card', text: 'Nên khảo sát sinh viên trước.' });
    await linh.next('card', (m) => m.card.status === 'ready');
    linh.send({ type: 'chat', text: 'Xin chào cả nhóm' });
    await linh.next('message', (m) => m.message.status === 'ready');
    await store.flush();
    await new Promise((r) => setTimeout(r, 50));
    await store.flush();
    first.stop();

    const second = await serve(new WriteBehindStore(database, 5));
    const again = await second.connect();
    again.send({ type: 'resume', roomId: welcome.room.id, token: welcome.token! });
    const restored = await again.next('welcome');
    expect(restored.you).toBe(welcome.you);
    expect(restored.room.terms).toEqual(['MVP']);
    expect(restored.room.cards.map((c) => c.textEn)).toEqual(['We should interview users first.']);
    expect(restored.room.messages).toHaveLength(1);
  });

  it('without a database, a restart ends the meeting with a clear answer', async () => {
    const first = await serve(new MemoryStore());
    const linh = await first.connect();
    linh.send(create);
    const welcome = await linh.next('welcome');
    first.stop();
    const second = await serve(new MemoryStore());
    const again = await second.connect();
    again.send({ type: 'resume', roomId: welcome.room.id, token: welcome.token! });
    await again.next('resume_failed');
  });

  it.each(['error', 'hang'] as const)('a database that does "%s" never blocks the meeting and raises a notice', async (mode) => {
    const database = new FakeDatabase();
    database.down = mode;
    const store = new WriteBehindStore(database, 5, 80);
    const server = await serve(store);
    const linh = await server.connect();
    const started = Date.now();
    linh.send(create);
    await linh.next('welcome');
    linh.send({ type: 'text_card', text: 'Nên khảo sát sinh viên trước.' });
    await linh.next('card');
    expect(Date.now() - started).toBeLessThan(500);
    await linh.next('storage', (m) => m.ok === false);
    // When the database is back, what was waiting is written.
    database.down = 'no';
    await linh.next('storage', (m) => m.ok === true);
    expect([...database.docs.keys()].some((k) => k.includes('/cards/'))).toBe(true);
  });

  it('keeps working when the text model fails, and offers a retry', async () => {
    const provider = new FakeProvider();
    const real = provider.idea;
    provider.idea = async () => {
      throw new AiError('rate_limit', '429');
    };
    const server = await serve(new MemoryStore(), provider);
    const linh = await server.connect();
    linh.send(create);
    await linh.next('welcome');
    linh.send({ type: 'text_card', text: 'Nên khảo sát sinh viên trước.' });
    const delayed = await linh.next('card', (m) => m.card.status === 'delayed');
    provider.idea = real;
    linh.send({ type: 'retry_card', cardId: delayed.card.id });
    await linh.next('card', (m) => m.card.status === 'ready');
  });

  it('without a key, shows text untranslated and says speech cannot be transcribed', async () => {
    const server = await serve(new MemoryStore(), noKeyProvider());
    const linh = await server.connect();
    linh.send(create);
    await linh.next('welcome');
    linh.send({ type: 'text_card', text: 'Nên khảo sát sinh viên trước.' });
    const card = await linh.next('card', (m) => m.card.status === 'untranslated');
    expect(card.card.textVi).toBe('Nên khảo sát sinh viên trước.');
    linh.send({ type: 'ptt_start', turnId: 't' });
    linh.send({ type: 'ptt_end', turnId: 't' });
    await linh.next('turn');
  });

  it('moves the whole room to direct voice when LiveKit fails for one person', async () => {
    const livekit: LiveKitVoice = { url: 'ws://example.invalid', token: async () => 'token' };
    const server = await serve(new MemoryStore(), new FakeProvider(), livekit);
    const linh = await server.connect();
    linh.send(create);
    const welcome = await linh.next('welcome');
    expect(welcome.room.voiceTransport).toBe('livekit');
    const ali = await server.connect();
    ali.send({ type: 'join', roomId: welcome.room.id, name: 'Ali', lang: 'en' });
    await ali.next('welcome');
    ali.send({ type: 'voice_failed' });
    await linh.next('voice_transport', (m) => m.transport === 'mesh' && m.failed);
    await ali.next('voice_transport');
  });

  it('checks every message and only lets the author edit', async () => {
    const server = await serve(new MemoryStore());
    const linh = await server.connect();
    linh.send({ type: 'join', roomId: 'nope', name: 'x', lang: 'vi' });
    await linh.next('join_error', (m) => m.code === 'room_not_found');
    linh.send({ type: 'create', name: '   ', lang: 'vi', terms: [], voiceMode: 'same_room' });
    await linh.next('join_error', (m) => m.code === 'bad_input');
    linh.send(create);
    const welcome = await linh.next('welcome');
    linh.send({ type: 'text_card', text: 'x'.repeat(2000) });
    linh.send({ type: 'text_card', text: 'Một ý tưởng khá dài' });
    const card = await linh.next('card');
    expect(card.card.text).toBe('Một ý tưởng khá dài');
    const ali = await server.connect();
    ali.send({ type: 'join', roomId: welcome.room.id, name: 'Ali', lang: 'en' });
    await ali.next('welcome');
    ali.send({ type: 'edit_card', cardId: card.card.id, text: 'changed by someone else' });
    ali.send({ type: 'ping' });
    await ali.next('pong');
    expect(ali.inbox.some((m) => m.type === 'card' && m.card.text === 'changed by someone else')).toBe(false);
  });

  it('lets only the author fix a chat message, translates it again and saves it', async () => {
    const database = new FakeDatabase();
    const store = new WriteBehindStore(database, 5);
    const server = await serve(store);
    const linh = await server.connect();
    linh.send(create);
    const welcome = await linh.next('welcome');
    linh.send({ type: 'hand', raised: true });
    linh.send({ type: 'chat', text: 'Chào bạn' });
    const { message } = await linh.next('message');
    await linh.next('participants', (m) => m.participants[0].handAt !== null);
    expect(linh.inbox.findLast((m) => m.type === 'participants')?.participants[0].handAt).toBeNull();
    const ali = await server.connect();
    ali.send({ type: 'join', roomId: welcome.room.id, name: 'Ali', lang: 'en' });
    ali.send({ type: 'edit_message', messageId: message.id, text: 'not mine' });
    linh.send({ type: 'edit_message', messageId: message.id, text: 'Chào cả nhóm' });
    const fixed = await ali.next('message', (m) => m.message.status === 'ready' && m.message.revision === 2);
    expect(fixed.message.textEn).toBe('[EN] Chào cả nhóm');
    // The answer for the old text arrives too late and changes nothing.
    await new Promise((r) => setTimeout(r, 100));
    expect(linh.inbox.some((m) => m.type === 'message' && m.message.text === 'not mine')).toBe(false);
    await store.flush();
    expect(database.docs.get(`rooms/${welcome.room.id}/messages/${message.id}`)?.textEn).toBe('[EN] Chào cả nhóm');
  });

  it('marks what is important and urgent, until someone changes a mark', async () => {
    const server = await serve(new MemoryStore());
    const linh = await server.connect();
    linh.send(create);
    const welcome = await linh.next('welcome');
    linh.send({ type: 'text_card', text: 'Gấp lắm, deadline là thứ sáu nhé.' });
    const { card } = await linh.next('card', (m) => m.card.urgent);
    expect(card).toMatchObject({ important: true, urgent: true, start: '2027-01-08T17:00', marksPicked: false });
    linh.send({ type: 'edit_card', cardId: card.id, text: 'Mình thích màu xanh hơn.' });
    await linh.next('card', (m) => m.card.revision === 2 && m.card.topicId !== null && !m.card.important && !m.card.start);
    // Anyone may correct the marks, and then they stay.
    const ali = await server.connect();
    ali.send({ type: 'join', roomId: welcome.room.id, name: 'Ali', lang: 'en' });
    ali.send({ type: 'set_marks', cardId: card.id, important: true, urgent: false });
    await linh.next('card', (m) => m.card.marksPicked && m.card.important);
    linh.send({ type: 'edit_card', cardId: card.id, text: 'Việc này gấp thật đó nhé.' });
    const again = await linh.next('card', (m) => m.card.revision === 3 && m.card.googleQuery !== '');
    expect(again.card).toMatchObject({ important: true, urgent: false });
  });

  it('writes the notes by itself after four new entries, and hides a failed automatic run', async () => {
    const quiet = TIMING.notesQuietMs;
    TIMING.notesQuietMs = 50;
    try {
      const provider = new FakeProvider();
      const real = provider.summary;
      let runs = 0;
      provider.summary = async () => {
        runs++;
        throw new AiError('rate_limit', '429');
      };
      const server = await serve(new MemoryStore(), provider);
      const linh = await server.connect();
      linh.send(create);
      await linh.next('welcome');
      const say = async (words: string[]) => {
        for (const text of words) linh.send({ type: 'chat', text });
        await linh.next('message', (m) => m.message.text === words.at(-1) && m.message.status === 'ready');
      };
      await say(['Một', 'Hai', 'Ba']);
      await new Promise((r) => setTimeout(r, 120));
      expect(runs).toBe(0);
      await say(['Bốn']);
      const failed = await linh.next('summary', (m) => m.summary.status !== 'working');
      expect(failed.summary).toEqual({ status: 'idle', error: null, data: null });
      provider.summary = real;
      await say(['Năm', 'Sáu', 'Bảy', 'Tám']);
      const ready = await linh.next('summary', (m) => m.summary.status === 'ready');
      expect(ready.summary.data!.ideas).toHaveLength(8);
    } finally {
      TIMING.notesQuietMs = quiet;
    }
  });
});
