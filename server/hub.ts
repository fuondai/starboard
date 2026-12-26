// WebSocket connections: validates every message and applies it to the right room.
import { randomInt } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { clientMessage, type ClientMessage } from '../shared/protocol';
import { generateRoomCode, normalizeRoomCode } from '../shared/roomCode';
import type { Provider } from './ai/types';
import { Content } from './room/content';
import { Polls } from './room/polls';
import { Room, send, type Person } from './room/room';
import { Talk } from './room/talk';
import type { RoomStore } from './store/types';
import type { LiveKitVoice } from './voice/livekit';

const MAX_ROOMS = 200;
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const SPEECH_IDLE_MS = 15000;

interface Session {
  room: Room | null;
  person: Person | null;
  alive: boolean;
  count: number;
  windowStart: number;
  /** Messages are handled strictly in order, also while a room is being loaded from the store. */
  queue: Promise<void>;
}

export interface HubOptions {
  provider: Provider;
  store: RoomStore;
  /** null when LiveKit is not configured: the browsers then connect to each other directly. */
  livekit: LiveKitVoice | null;
}

export function createHub({ provider, store, livekit }: HubOptions) {
  const rooms = new Map<string, Room>();
  const loading = new Map<string, Promise<Room | undefined>>();
  const content = new Content(provider);
  const polls = new Polls(provider, content.fill);
  const talk = new Talk(provider, content);
  const sessions = new Map<WebSocket, Session>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const defaultTransport = livekit ? 'livekit' : 'mesh';

  store.onStatus((ok) => {
    for (const socket of sessions.keys()) send(socket, { type: 'storage', ok });
  });

  async function findRoom(input: string): Promise<Room | undefined> {
    const code = normalizeRoomCode(input);
    if (!code) return undefined;
    const live = rooms.get(code);
    if (live) return live;
    let pending = loading.get(code);
    if (!pending) {
      pending = store.load(code).then((saved) => {
        if (!saved) return undefined;
        const room = rooms.get(code) ?? Room.restore(saved, defaultTransport, store);
        rooms.set(code, room);
        return room;
      });
      loading.set(code, pending);
      void pending.catch(() => {}).finally(() => loading.delete(code));
    }
    return pending;
  }

  function welcome(socket: WebSocket, room: Room, person: Person | null): void {
    send(socket, {
      type: 'welcome', you: person?.id ?? null, token: person?.token ?? null,
      provider: provider.mode, storageOk: store.ok, room: room.snapshot(),
    });
  }

  function attach(socket: WebSocket, session: Session, room: Room, person: Person): void {
    if (socket.readyState !== socket.OPEN) return;
    detach(socket, session);
    const previous = person.socket;
    if (previous && previous !== socket) {
      // The same person opened the room again: the newest connection wins.
      const old = sessions.get(previous);
      if (old) old.person = old.room = null;
      send(previous, { type: 'replaced' });
      previous.close(4001, 'replaced');
    }
    if (person.turnId) talk.end(room, person, person.turnId);
    clearTimeout(person.idleTimer);
    session.room = room;
    session.person = person;
    person.socket = socket;
    person.online = true;
    person.seq = room.nextSequence();
    room.emptySince = null;
    welcome(socket, room, person);
    room.broadcastPeople();
    content.fill.soon(room);
  }

  function detach(socket: WebSocket, session: Session): void {
    const { room, person } = session;
    session.room = session.person = null;
    if (!room) return;
    room.watchers.delete(socket);
    if (person && person.socket === socket) {
      if (person.turnId) talk.end(room, person, person.turnId);
      person.socket = null;
      person.online = false;
      person.handAt = null;
      // Keep the speech pipeline briefly so the last turn can still become a card.
      person.idleTimer = setTimeout(() => {
        person.speaker?.dispose();
        person.speaker = null;
      }, SPEECH_IDLE_MS);
      room.broadcastPeople();
    }
    if (room.watchers.size === 0 && ![...room.people.values()].some((p) => p.online)) room.emptySince = Date.now();
  }

  /** If LiveKit fails for one person, everybody moves to direct connections, so nobody is split off. */
  function fallBackToMesh(room: Room): void {
    if (room.voiceTransport === 'mesh') return;
    room.voiceTransport = 'mesh';
    room.changedSettings();
    room.broadcast({ type: 'voice_transport', transport: 'mesh', failed: true });
  }

  async function handle(socket: WebSocket, session: Session, message: ClientMessage): Promise<void> {
    switch (message.type) {
      case 'ping':
        return send(socket, { type: 'pong' });
      case 'create': {
        if (rooms.size >= MAX_ROOMS) return send(socket, { type: 'join_error', code: 'server_busy' });
        let code = generateRoomCode(randomInt);
        while (rooms.has(code)) code = generateRoomCode(randomInt);
        const room = new Room(code, message.terms, defaultTransport, store);
        room.voiceMode = message.voiceMode;
        rooms.set(code, room);
        room.changedSettings();
        return attach(socket, session, room, room.addPerson(message.name, message.lang, message.country));
      }
      case 'join': {
        const room = await findRoom(message.roomId).catch(() => undefined);
        if (!room) return send(socket, { type: 'join_error', code: 'room_not_found' });
        if (room.isFull()) return send(socket, { type: 'join_error', code: 'room_full' });
        if (socket.readyState !== socket.OPEN) return;
        return attach(socket, session, room, room.addPerson(message.name, message.lang, message.country));
      }
      case 'resume': {
        let room: Room | undefined;
        try {
          room = await findRoom(message.roomId);
        } catch {
          return send(socket, { type: 'join_error', code: 'server_busy' }); // the browser tries again
        }
        const person = room && [...room.people.values()].find((p) => p.token === message.token);
        if (!room || !person) return send(socket, { type: 'resume_failed' });
        if (!person.online && room.isFull()) return send(socket, { type: 'join_error', code: 'room_full' });
        return attach(socket, session, room, person);
      }
      case 'watch': {
        const room = await findRoom(message.roomId).catch(() => undefined);
        if (!room) return send(socket, { type: 'join_error', code: 'room_not_found' });
        if (socket.readyState !== socket.OPEN) return;
        detach(socket, session);
        session.room = room;
        room.watchers.add(socket);
        room.emptySince = null;
        return welcome(socket, room, null);
      }
    }

    const { room, person } = session;
    if (!room || !person) return;
    switch (message.type) {
      case 'leave': {
        if (person.turnId) talk.end(room, person, person.turnId);
        session.room = session.person = null;
        room.removePerson(person.id);
        room.broadcastPeople();
        if (![...room.people.values()].some((p) => p.online)) room.emptySince = Date.now();
        return send(socket, { type: 'left' });
      }
      case 'mic':
        person.micEnabled = message.enabled;
        if (message.enabled) talk.speakerFor(room, person).warmUp();
        return;
      case 'ptt_start':
        return talk.start(room, person, message.turnId);
      case 'ptt_end':
        return talk.end(room, person, message.turnId);
      case 'ptt_cancel':
        return talk.cancel(room, person, message.turnId);
      case 'text_card':
        return content.addCard(room, person, message.text, 'typed', null);
      case 'edit_card':
        return content.editCard(room, message.cardId, message.text, person.id);
      case 'delete_card':
        return content.deleteCard(room, message.cardId, person.id);
      case 'retry_card':
        return content.retryCard(room, message.cardId);
      case 'move_card':
        return content.moveCard(room, message.cardId, message.topicId);
      case 'set_marks':
        return content.setMarks(room, message.cardId, message.important, message.urgent);
      case 'vote':
        return content.vote(room, message.id, person.id, message.choice);
      case 'create_poll':
        return polls.create(room, person, message.question, message.options);
      case 'start_poll':
        return polls.start(room, person, message.source);
      case 'vote_poll':
        return polls.vote(room, message.pollId, person.id, message.optionId);
      case 'close_poll':
        return polls.close(room, message.pollId);
      case 'attach_link':
        // Reading the page can take seconds, and must not hold up what this person does next.
        return void content.attachLink(room, message.cardId, message.url, person.id);
      case 'attach_image':
        return content.attachImage(room, message.cardId, message.src, person.id);
      case 'detach':
        return content.detach(room, message.cardId, person.id);
      case 'remove_link':
        return content.removeLink(room, message.linkId);
      case 'unlink_idea':
        return content.unlinkIdea(room, message.id);
      case 'chat':
        if (person.handAt !== null) {
          person.handAt = null;
          room.broadcastPeople();
        }
        return content.addMessage(room, person, message.text);
      case 'edit_message':
        return content.editMessage(room, message.messageId, message.text, person.id);
      case 'delete_message':
        return content.deleteMessage(room, message.messageId, person.id);
      case 'retry_message':
        return content.retryMessage(room, message.messageId);
      case 'hand':
        person.handAt = message.raised ? Date.now() : null;
        return room.broadcastPeople();
      case 'voice_mode':
        room.voiceMode = message.mode;
        room.changedSettings();
        return room.broadcast({ type: 'voice_mode', mode: message.mode });
      case 'voice_token': {
        if (!livekit || room.voiceTransport !== 'livekit') return;
        try {
          const token = await livekit.token(room.id, person.id, person.name);
          return send(socket, { type: 'voice_token', url: livekit.url, token });
        } catch (error) {
          console.warn(`[livekit] token failed: ${(error as Error).message}`);
          return fallBackToMesh(room);
        }
      }
      case 'voice_failed':
        return fallBackToMesh(room);
      case 'set_lang':
        if (person.lang === message.lang) return;
        person.lang = message.lang;
        room.changedPerson(person);
        person.speaker?.replace();
        content.fill.soon(room);
        return room.broadcastPeople();
      case 'set_country':
        person.country = message.country;
        room.changedPerson(person);
        return room.broadcastPeople();
      case 'summary':
        void content.summarise(room);
        return;
      case 'signal': {
        const target = room.people.get(message.to);
        if (!target?.socket) return;
        return send(target.socket, { type: 'signal', from: person.id, fromSeq: person.seq, toSeq: target.seq, data: message.data });
      }
    }
  }

  function onData(socket: WebSocket, session: Session, data: RawData, binary: boolean): void {
    const buffer = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
    if (binary) {
      if (buffer.length > 64 * 1024 || buffer.length % 2 !== 0) return;
      session.queue = session.queue.then(() => {
        if (session.person) talk.audio(session.person, buffer);
      });
      return;
    }
    const now = Date.now();
    if (now - session.windowStart > 1000) {
      session.windowStart = now;
      session.count = 0;
    }
    if (++session.count > 300) return socket.close(1008, 'too many messages');
    let json: unknown;
    try {
      json = JSON.parse(buffer.toString('utf8'));
    } catch {
      return;
    }
    const parsed = clientMessage.safeParse(json);
    if (!parsed.success) {
      if (/^(create|join)$/.test((json as { type?: string })?.type ?? '')) send(socket, { type: 'join_error', code: 'bad_input' });
      return;
    }
    session.queue = session.queue
      .then(() => handle(socket, session, parsed.data))
      .catch((error) => console.error('[hub] message failed:', error));
  }

  wss.on('connection', (socket) => {
    const session: Session = { room: null, person: null, alive: true, count: 0, windowStart: 0, queue: Promise.resolve() };
    sessions.set(socket, session);
    socket.on('pong', () => (session.alive = true));
    socket.on('message', (data, binary) => onData(socket, session, data, binary));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      detach(socket, session);
      sessions.delete(socket);
    });
  });

  const heartbeat = setInterval(() => {
    for (const [socket, session] of sessions) {
      if (!session.alive) {
        socket.terminate();
        continue;
      }
      session.alive = false;
      socket.ping();
    }
    for (const [code, room] of rooms) {
      if (room.emptySince && Date.now() - room.emptySince > ROOM_TTL_MS) {
        for (const id of [...room.people.keys()]) room.removePerson(id, false);
        rooms.delete(code);
      }
    }
  }, 10000);
  heartbeat.unref();

  return {
    upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
      // Only pages served by this server may connect.
      const origin = request.headers.origin;
      if (origin && URL.parse(origin)?.host !== request.headers.host) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
    },
  };
}
