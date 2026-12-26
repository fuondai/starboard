// One warm Live session per speaking person, the life of each talk turn, and the WAV fallback.
import { encodeWav, peakRms } from '../../shared/pcm';
import type { SpeechState } from '../../shared/types';
import { TIMING } from '../config';
import type { AiError, LiveConnection, LiveOptions, Provider } from '../ai/types';
import { TurnTranscript } from './transcript';

export interface SpeakerEvents {
  state(state: SpeechState): void;
  interim(turnId: string, text: string): void;
  /** Exactly one of result, empty or failed is called for every turn. */
  result(turnId: string, text: string, via: 'live' | 'fallback'): void;
  empty(turnId: string): void;
  failed(turnId: string): void;
}

interface Slot {
  conn: LiveConnection;
  ready: boolean;
  dead: boolean;
  openedAt: number;
  turn: Turn | null;
}

interface Turn {
  id: string;
  slot: Slot;
  chunks: Buffer[];
  bytes: number;
  started: boolean;
  ended: boolean;
  fallingBack: boolean;
  transcript: TurnTranscript;
  timeout?: NodeJS.Timeout;
  quiet?: NodeJS.Timeout;
}

const MAX_TURN_BYTES = 65 * 32000;
const SILENCE_RMS = 0.004;
const MIN_BYTES = 0.25 * 32000;

export class Speaker {
  private warm: Slot | null = null;
  private current: Turn | null = null;
  private readonly slots = new Set<Slot>();
  private readonly pending = new Set<Turn>();
  private failures = 0;
  private reconnect?: NodeJS.Timeout;
  private readonly renew: NodeJS.Timeout;
  private disposed = false;

  constructor(
    private readonly provider: Provider,
    private readonly options: () => LiveOptions,
    private readonly events: SpeakerEvents,
  ) {
    this.renew = setInterval(() => {
      if (this.warm && !this.warm.turn && Date.now() - this.warm.openedAt > TIMING.sessionRenewMs) this.replace();
    }, 15000);
  }

  /** Opens the warm session ahead of the first press. */
  warmUp(): void {
    if (this.disposed || this.provider.mode === 'none') return;
    if (!this.warm || this.warm.dead) this.warm = this.open();
  }

  /** Opens a fresh session first, then retires the old one (after its turn, if it has one). */
  replace(): void {
    if (this.disposed || this.provider.mode === 'none') return;
    const old = this.warm;
    this.warm = this.open();
    if (old && !old.turn) this.drop(old);
  }

  private open(): Slot {
    clearTimeout(this.reconnect);
    const slot = { ready: false, dead: false, openedAt: Date.now(), turn: null } as unknown as Slot;
    this.events.state('connecting');
    slot.conn = this.provider.openLive(this.options(), {
      onInterim: (text) => {
        const turn = slot.turn;
        if (!turn || turn.fallingBack || !turn.transcript.addInterim(text)) return;
        if (turn.ended) clearTimeout(turn.quiet); // more text is coming
        this.events.interim(turn.id, turn.transcript.preview);
      },
      onFinal: (text, finished) => {
        const turn = slot.turn;
        if (!turn || turn.fallingBack || !turn.transcript.addFinal(text)) return;
        this.events.interim(turn.id, turn.transcript.preview);
        if (!turn.ended) return;
        clearTimeout(turn.quiet);
        turn.quiet = setTimeout(() => this.finishLive(turn, false), finished ? 150 : TIMING.quietMs);
      },
      onTurnComplete: () => {
        const turn = slot.turn;
        if (turn && turn.ended && !turn.fallingBack) this.finishLive(turn, true);
      },
      onGoAway: () => {
        if (slot === this.warm && !slot.turn) this.replace();
      },
      onDead: (error) => this.onDead(slot, error),
    });
    this.slots.add(slot);
    slot.conn.ready.then(
      () => {
        if (slot.dead || this.disposed) return;
        slot.ready = true;
        this.failures = 0;
        this.events.state('ready');
        const turn = slot.turn;
        if (turn && !turn.fallingBack) {
          this.startOnSlot(turn);
          if (turn.ended) slot.conn.endActivity();
        }
      },
      () => {}, // reported through onDead
    );
    return slot;
  }

  private startOnSlot(turn: Turn): void {
    turn.started = true;
    turn.slot.conn.startActivity();
    for (const chunk of turn.chunks) turn.slot.conn.sendAudio(chunk);
  }

  private onDead(slot: Slot, error: AiError): void {
    slot.dead = true;
    this.slots.delete(slot);
    console.warn(`[speech] session lost: ${error.kind}: ${error.message}`);
    if (this.disposed) return;
    const turn = slot.turn;
    if (turn && turn.ended && !turn.fallingBack) void this.fallback(turn);
    if (this.warm !== slot) return;
    this.warm = null;
    if (error.kind === 'bad_key') {
      this.events.state('bad_key');
      return;
    }
    this.events.state('error');
    const delay = Math.min(30000, 1000 * 2 ** this.failures++);
    this.reconnect = setTimeout(() => this.warmUp(), delay);
  }

  start(turnId: string): void {
    if (this.current) this.end(this.current.id);
    // A session that still waits for an earlier transcript is never reused, so texts cannot mix.
    if (!this.warm || this.warm.dead || this.warm.turn) this.warm = this.open();
    const turn: Turn = {
      id: turnId, slot: this.warm, chunks: [], bytes: 0, started: false, ended: false, fallingBack: false,
      transcript: new TurnTranscript(),
    };
    this.warm.turn = turn;
    this.current = turn;
    this.pending.add(turn);
    if (turn.slot.ready) this.startOnSlot(turn);
  }

  audio(chunk: Buffer): void {
    const turn = this.current;
    if (!turn || turn.bytes + chunk.length > MAX_TURN_BYTES) return;
    turn.chunks.push(chunk);
    turn.bytes += chunk.length;
    if (turn.started && !turn.slot.dead) turn.slot.conn.sendAudio(chunk);
  }

  end(turnId: string): void {
    const turn = this.current;
    if (!turn || turn.id !== turnId) return;
    this.current = null;
    turn.ended = true;
    if (turn.bytes < MIN_BYTES || peakRms(Buffer.concat(turn.chunks)) < SILENCE_RMS) {
      this.settle(turn, false);
      this.events.empty(turn.id);
      return;
    }
    if (turn.slot.dead) {
      void this.fallback(turn);
      return;
    }
    if (turn.started) turn.slot.conn.endActivity();
    // Everything heard is already final: wait only briefly for more.
    if (turn.transcript.finalText && !turn.transcript.pending) {
      turn.quiet = setTimeout(() => this.finishLive(turn, false), TIMING.settledMs);
    }
    turn.timeout = setTimeout(() => {
      if (turn.transcript.finalText) this.finishLive(turn, false);
      else void this.fallback(turn);
    }, TIMING.finalTimeoutMs);
  }

  /** Throws the turn away. Nothing is transcribed and no event follows. */
  cancel(turnId: string): void {
    const turn = this.current;
    if (!turn || turn.id !== turnId) return;
    this.current = null;
    turn.ended = true;
    this.settle(turn, false);
  }

  private finishLive(turn: Turn, sessionIsClean: boolean): void {
    if (turn.transcript.done) return;
    const text = turn.transcript.finalText;
    if (!text) {
      void this.fallback(turn);
      return;
    }
    this.settle(turn, sessionIsClean);
    this.events.result(turn.id, text, 'live');
  }

  private async fallback(turn: Turn): Promise<void> {
    if (turn.transcript.done || turn.fallingBack) return;
    turn.fallingBack = true; // late Live messages for this turn are ignored from now on
    clearTimeout(turn.timeout);
    clearTimeout(turn.quiet);
    const audio = Buffer.concat(turn.chunks);
    this.release(turn.slot, false);
    try {
      const text = await this.provider.transcribe(encodeWav(audio), this.options());
      if (!this.settle(turn, false)) return;
      if (text) this.events.result(turn.id, text, 'fallback');
      else this.events.empty(turn.id);
    } catch (error) {
      console.warn(`[speech] fallback failed: ${(error as Error).message}`);
      if (this.settle(turn, false)) this.events.failed(turn.id);
    }
  }

  /** Marks the turn finished (only once), frees its audio and its session. */
  private settle(turn: Turn, sessionIsClean: boolean): boolean {
    if (!turn.transcript.close()) return false;
    clearTimeout(turn.timeout);
    clearTimeout(turn.quiet);
    turn.chunks = []; // audio is never stored
    this.pending.delete(turn);
    if (!turn.fallingBack) this.release(turn.slot, sessionIsClean);
    return true;
  }

  private release(slot: Slot, clean: boolean): void {
    slot.turn = null;
    if (this.disposed) return;
    if (clean && !slot.dead && slot === this.warm) return;
    if (slot === this.warm) this.replace();
    else this.drop(slot);
  }

  private drop(slot: Slot): void {
    slot.dead = true;
    this.slots.delete(slot);
    slot.conn.close();
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.renew);
    clearTimeout(this.reconnect);
    for (const turn of this.pending) {
      turn.transcript.close();
      clearTimeout(turn.timeout);
      clearTimeout(turn.quiet);
      turn.chunks = [];
    }
    for (const slot of this.slots) slot.conn.close();
    this.slots.clear();
    this.pending.clear();
    this.warm = null;
    this.current = null;
  }
}
