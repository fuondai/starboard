// Everything the page knows and does in a meeting: socket, microphone, talking and voice.
// Components only read `state` and call methods here.
import type { ClientMessage, JoinError, ServerMessage, SignalData } from '../../../shared/protocol';
import type { Lang, ProviderMode, RoomSnapshot, SpeechState, TurnOutcome, VoiceMode, VoiceTransportKind } from '../../../shared/types';
import { Mic } from '../audio/mic';
import { MeshTransport } from '../rtc/mesh';
import type { PeerState, VoiceTransport } from '../rtc/transport';
import { Timings } from './timings';

export type Connection = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';
export type TalkState = 'idle' | 'held' | 'locked';
export type NoticeKey = 'turn_empty' | 'turn_failed' | 'turn_busy' | 'turn_no_key' | 'turn_cancelled' | 'voice_failed' | 'copied' | 'room_gone';

export interface State {
  connection: Connection;
  room: RoomSnapshot | null;
  you: string | null;
  provider: ProviderMode | null;
  storageOk: boolean;
  speech: SpeechState;
  captions: Record<string, { turnId: string; text: string }>;
  talk: TalkState;
  peers: Record<string, PeerState>;
  soundBlocked: boolean;
  joinError: JoinError | null;
  joining: boolean;
  /** Set when this page can no longer take part in the meeting. */
  ended: 'gone' | 'replaced' | null;
  notice: { key: NoticeKey; id: number } | null;
  version: number;
}

const initial = (): State => ({
  connection: 'idle', room: null, you: null, provider: null, storageOk: true, speech: 'off', captions: {},
  talk: 'idle', peers: {}, soundBlocked: false, joinError: null, joining: false, ended: null, notice: null, version: 0,
});

const tokenKey = (roomId: string) => `starboard.token.${roomId}`;
const TAP_MS = 350;
const TAIL_MS = 200;
const MAX_TALK_MS = 60000;

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

export class Session {
  state = initial();
  readonly mic = new Mic(() => this.onMic());
  readonly timings = new Timings(() => this.update({}));
  private readonly listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private hello: ClientMessage | null = null;
  private watching = false;
  private voice: VoiceTransport | null = null;
  private retry = 0;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private pingTimer?: ReturnType<typeof setInterval>;
  private lastPong = 0;
  private turnId: string | null = null;
  private pressedAt = 0;
  private tail?: { timer: ReturnType<typeof setTimeout>; finish(): void };
  private maxTimer?: ReturnType<typeof setTimeout>;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private noticeId = 0;

  constructor() {
    window.addEventListener('offline', () => {
      if (!this.hello) return;
      this.dropSocket();
      this.update({ connection: 'offline' });
    });
    window.addEventListener('online', () => {
      if (this.hello && !this.socket) this.open();
    });
    window.addEventListener('blur', () => this.stopTalking());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.state;

  private update(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch, version: this.state.version + 1 };
    for (const listener of this.listeners) listener();
  }

  private updateRoom(patch: Partial<RoomSnapshot>): void {
    if (this.state.room) this.update({ room: { ...this.state.room, ...patch } });
  }

  /** What a card or message says, without the word filter, to edit it. */
  written(id: string): string {
    return [...(this.state.room?.cards ?? []), ...(this.state.room?.messages ?? [])].find((e) => e.id === id)?.text ?? '';
  }

  notify(key: NoticeKey): void {
    clearTimeout(this.noticeTimer);
    this.update({ notice: { key, id: ++this.noticeId } });
    this.noticeTimer = setTimeout(() => this.update({ notice: null }), 5000);
  }

  // ---- connection ----

  create(name: string, lang: Lang, country: string, terms: string[], voiceMode: VoiceMode): void {
    this.enter({ type: 'create', name, lang, country, terms, voiceMode });
  }

  join(roomId: string, name: string, lang: Lang, country: string): void {
    this.enter({ type: 'join', roomId, name, lang, country });
  }

  /** Returns false when this tab has no saved seat in that meeting. */
  resume(roomId: string): boolean {
    const token = sessionStorage.getItem(tokenKey(roomId));
    if (!token) return false;
    if (this.state.room?.id === roomId || this.hello) return true;
    this.enter({ type: 'resume', roomId, token });
    if (sessionStorage.getItem('starboard.micOn') === '1' && this.mic.state === 'off') void this.mic.enable();
    return true;
  }

  watch(roomId: string): void {
    if (this.hello) return;
    this.watching = true;
    this.enter({ type: 'watch', roomId });
  }

  clearJoinError(): void {
    if (this.state.joinError) this.update({ joinError: null });
  }

  private enter(hello: ClientMessage): void {
    this.dropSocket();
    this.hello = hello;
    this.retry = 0;
    this.update({ joinError: null, joining: true, ended: null, connection: 'connecting' });
    this.open();
  }

  private open(): void {
    clearTimeout(this.retryTimer);
    if (!this.hello) return;
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.socket = socket;
    socket.onopen = () => {
      this.lastPong = Date.now();
      socket.send(JSON.stringify(this.hello));
      this.pingTimer = setInterval(() => {
        if (Date.now() - this.lastPong > 12000) return this.lost();
        this.send({ type: 'ping' });
      }, 4000);
    };
    socket.onmessage = (event) => this.receive(JSON.parse(event.data) as ServerMessage);
    socket.onclose = () => this.lost();
  }

  private dropSocket(): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.retryTimer);
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
  }

  private lost(): void {
    this.dropSocket();
    if (!this.hello) return;
    this.cancelTalking();
    this.update({ connection: navigator.onLine ? 'reconnecting' : 'offline', captions: {} });
    const delay = Math.min(5000, 500 * 2 ** this.retry++);
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case 'pong':
        this.lastPong = Date.now();
        return;
      case 'welcome': {
        this.retry = 0;
        const room = message.room;
        if (message.token && message.you) {
          sessionStorage.setItem(tokenKey(room.id), message.token);
          this.hello = { type: 'resume', roomId: room.id, token: message.token };
          if (location.pathname !== `/r/${room.id}`) history.pushState(null, '', `/r/${room.id}${location.search}`);
        }
        this.update({
          connection: 'connected', room, you: message.you, provider: message.provider, storageOk: message.storageOk,
          joining: false, joinError: null, captions: {}, speech: 'off',
        });
        if (message.you) {
          this.startVoice(room.voiceTransport);
          this.onMic();
        }
        return;
      }
      case 'join_error':
        if (this.state.room) {
          // A rejoin that failed for now (for example the database did not answer): keep trying.
          if (message.code === 'server_busy') return this.lost();
          this.end('gone');
          return;
        }
        this.hello = null;
        this.dropSocket();
        this.update({ joining: false, joinError: message.code, connection: 'idle' });
        return;
      case 'resume_failed':
        if (this.state.room) return this.end('gone');
        if (this.hello?.type === 'resume') sessionStorage.removeItem(tokenKey(this.hello.roomId));
        this.hello = null;
        this.dropSocket();
        this.update({ joining: false, connection: 'idle' });
        this.notify('room_gone');
        return;
      case 'replaced':
        return this.end('replaced');
      case 'left':
        return;
      case 'storage':
        return this.update({ storageOk: message.ok });
      case 'participants': {
        const before = this.state.room?.participants ?? [];
        for (const p of message.participants) {
          if (p.id !== this.state.you && !p.speaking && before.find((b) => b.id === p.id)?.speaking) this.timings.remoteRelease(p.id);
        }
        this.updateRoom({ participants: message.participants });
        if (this.state.you) this.voice?.sync(message.participants, this.state.you);
        return;
      }
      case 'voice_mode':
        this.updateRoom({ voiceMode: message.mode });
        this.voice?.setPlayback(message.mode === 'remote');
        return;
      case 'card': {
        const cards = this.state.room?.cards ?? [];
        const exists = cards.some((c) => c.id === message.card.id);
        this.updateRoom({ cards: exists ? cards.map((c) => (c.id === message.card.id ? message.card : c)) : [...cards, message.card] });
        this.timings.card(message.card, this.state.you);
        return;
      }
      case 'removed': {
        const room = this.state.room;
        if (room) this.updateRoom({ cards: room.cards.filter((c) => c.id !== message.id), messages: room.messages.filter((m) => m.id !== message.id) });
        return;
      }
      case 'topics':
        return this.updateRoom({ topics: message.topics });
      case 'links':
        this.updateRoom({ links: message.links });
        this.timings.links(message.links);
        return;
      case 'message': {
        const messages = this.state.room?.messages ?? [];
        const exists = messages.some((m) => m.id === message.message.id);
        this.updateRoom({ messages: exists ? messages.map((m) => (m.id === message.message.id ? message.message : m)) : [...messages, message.message] });
        return;
      }
      case 'polls':
        return this.updateRoom({ polls: message.polls });
      case 'summary':
        return this.updateRoom({ summary: message.summary });
      case 'caption': {
        const captions = { ...this.state.captions };
        if (message.text) captions[message.participantId] = { turnId: message.turnId, text: message.text };
        else if (captions[message.participantId]?.turnId === message.turnId) delete captions[message.participantId];
        if (message.text && message.participantId === this.state.you) this.timings.mark(message.turnId, 'interim');
        return this.update({ captions });
      }
      case 'turn':
        return this.onTurn(message.turnId, message.outcome);
      case 'speech':
        return this.update({ speech: message.state });
      case 'signal':
        return this.voice?.signal(message.from, message.fromSeq, message.toSeq, message.data);
      case 'voice_token': {
        const voice = this.voice;
        if (voice?.kind === 'livekit') void (voice as import('../rtc/livekit').LiveKitTransport).connect(message.url, message.token);
        return;
      }
      case 'voice_transport': {
        this.updateRoom({ voiceTransport: message.transport });
        if (message.failed) this.notify('voice_failed');
        if (this.state.you) this.startVoice(message.transport);
        return;
      }
    }
  }

  private end(reason: 'gone' | 'replaced'): void {
    this.cancelTalking();
    const roomId = this.state.room?.id;
    if (roomId && reason === 'gone') sessionStorage.removeItem(tokenKey(roomId));
    this.hello = null;
    this.dropSocket();
    this.stopVoice();
    this.mic.disable();
    this.update({ ended: reason, connection: 'offline' });
  }

  leave(): void {
    this.cancelTalking();
    const roomId = this.state.room?.id;
    this.send({ type: 'leave' });
    if (roomId) sessionStorage.removeItem(tokenKey(roomId));
    sessionStorage.removeItem('starboard.micOn');
    this.hello = null;
    this.watching = false;
    this.dropSocket();
    this.stopVoice();
    this.mic.disable();
    this.state = { ...initial(), version: this.state.version };
    history.pushState(null, '', `/${location.search}`);
    this.update({});
  }

  // ---- voice between people ----

  private startVoice(kind: VoiceTransportKind): void {
    // A socket reconnect keeps a working LiveKit connection.
    if (kind === 'livekit' && this.voice?.kind === 'livekit') return;
    this.stopVoice();
    const events = {
      peers: (peers: Record<string, PeerState>) => this.update({ peers }),
      soundBlocked: (soundBlocked: boolean) => this.update({ soundBlocked }),
    };
    const ready = () => {
      const room = this.state.room!;
      this.voice!.setPlayback(room.voiceMode === 'remote');
      this.voice!.setMic(this.mic.track);
      this.voice!.sync(room.participants, this.state.you!);
    };
    if (kind === 'mesh') {
      this.voice = new MeshTransport((to, data: SignalData) => this.send({ type: 'signal', to, data }), events);
      ready();
      return;
    }
    // LiveKit code is only downloaded when the server uses it.
    void import('../rtc/livekit').then(
      ({ LiveKitTransport }) => {
        if (this.voice || this.state.room?.voiceTransport !== 'livekit') return;
        this.voice = new LiveKitTransport(events, () => this.send({ type: 'voice_failed' }));
        ready();
        this.send({ type: 'voice_token' });
      },
      () => this.send({ type: 'voice_failed' }),
    );
  }

  private stopVoice(): void {
    this.voice?.close();
    this.voice = null;
  }

  resumeSound(): void {
    this.voice?.resumeSound();
  }

  receivedBytes(): Promise<number> {
    return this.voice?.receivedBytes() ?? Promise.resolve(0);
  }

  private onMic(): void {
    const on = this.mic.state === 'on';
    if (on) sessionStorage.setItem('starboard.micOn', '1');
    if (this.mic.state === 'denied') sessionStorage.removeItem('starboard.micOn');
    this.voice?.setMic(this.mic.track);
    if (this.state.you && !this.watching && this.state.connection === 'connected') this.send({ type: 'mic', enabled: on });
    if (!on) this.cancelTalking();
    this.update({});
  }

  // ---- hold to talk ----

  /** True when "same room" mode gives the floor to someone else. */
  floorTaken(): boolean {
    const room = this.state.room;
    return Boolean(room && room.voiceMode === 'same_room' && room.participants.some((p) => p.speaking && p.id !== this.state.you));
  }

  press(): void {
    if (this.state.talk === 'locked') return this.stopTalking();
    if (this.state.talk === 'held') return;
    if (this.mic.state !== 'on') {
      if (this.mic.state !== 'starting') void this.mic.enable();
      return;
    }
    this.tail?.finish();
    if (this.state.connection !== 'connected' || this.floorTaken()) return;
    const turnId = newId();
    if (!this.send({ type: 'ptt_start', turnId })) return;
    this.turnId = turnId;
    this.pressedAt = performance.now();
    this.timings.press(turnId);
    this.voice?.setTalking(true);
    this.mic.startSending((pcm) => {
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(pcm as Int16Array<ArrayBuffer>);
    });
    this.maxTimer = setTimeout(() => this.stopTalking(), MAX_TALK_MS);
    this.update({ talk: 'held' });
  }

  /** Letting go quickly keeps the microphone open ("tap to lock"). */
  release(): void {
    if (this.state.talk !== 'held') return;
    if (performance.now() - this.pressedAt < TAP_MS) return this.update({ talk: 'locked' });
    this.stopTalking();
  }

  stopTalking(): void {
    const turnId = this.turnId;
    if (!turnId) return;
    this.turnId = null;
    clearTimeout(this.maxTimer);
    this.timings.mark(turnId, 'release');
    // Keep sending a little so the last word is not cut off.
    const finish = () => {
      clearTimeout(this.tail?.timer);
      this.tail = undefined;
      this.mic.stopSending();
      this.voice?.setTalking(false);
      this.send({ type: 'ptt_end', turnId });
    };
    this.tail = { timer: setTimeout(finish, TAIL_MS), finish };
    this.update({ talk: 'idle' });
  }

  /** Throws away what is being said. */
  discardTalking(): void {
    const turnId = this.turnId;
    if (!turnId) return;
    this.turnId = null;
    clearTimeout(this.maxTimer);
    this.mic.stopSending();
    this.voice?.setTalking(false);
    this.send({ type: 'ptt_cancel', turnId });
    this.update({ talk: 'idle' });
  }

  private cancelTalking(): void {
    this.tail?.finish();
    if (!this.turnId) return;
    this.stopTalking();
    (this.tail as { finish(): void } | undefined)?.finish();
  }

  private onTurn(turnId: string, outcome: TurnOutcome): void {
    if (outcome === 'done') return this.timings.mark(turnId, 'final');
    if (outcome === 'busy' && this.turnId === turnId) this.cancelTalking();
    this.notify(`turn_${outcome}`);
  }

  setVoiceMode(mode: VoiceMode): void {
    this.send({ type: 'voice_mode', mode });
  }
}

export const session = new Session();
(window as unknown as { starboard: unknown }).starboard = { receivedBytes: () => session.receivedBytes() };
