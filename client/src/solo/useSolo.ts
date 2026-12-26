// Everything Solo remembers and does. The screen only shows it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeWav, floatToPcm16 } from '../../../shared/pcm';
import { isoDay } from '../../../shared/calendar';
import {
  addCards, boardNotes, KNOWN_CARDS, SpeechMemory, SURE, toKnown,
  type CardsAnswer, type SoloBoard, type SoloCard, type SoloError, type TalkEntry,
} from '../../../shared/solo';
import type { SoloText } from './strings';
import { DetectorMissing, listen, type Detector } from './vad';

const STORE = 'starboard.solo';
const AFTER_SUCCESS_MS = 10000;
const AFTER_FAILURE_MS = 30000;

interface Saved {
  cards: SoloCard[];
  /** The text of everything heard, plus the student's own notes. */
  talk: TalkEntry[];
  /** `used` is how much of the talk the page was made from. */
  board: (SoloBoard & { used: number }) | null;
}

export interface Status {
  key: SoloText;
  values?: Record<string, string | number>;
}

const EMPTY: Saved = { cards: [], talk: [], board: null };

function load(): Saved {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') };
  } catch {
    return EMPTY;
  }
}

const clock = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

class ApiError extends Error {
  constructor(readonly code: SoloError) {
    super(code);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (response.ok) return response.json();
  const { error } = (await response.json().catch(() => ({ error: 'busy' }))) as { error: SoloError };
  throw new ApiError(error);
}

const problem = (error: unknown): Status => ({ key: error instanceof ApiError ? `err_${error.code}` : 'err_offline' });

function wavBase64(chunks: Float32Array[]): string {
  const samples = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    samples.set(chunk, at);
    at += chunk.length;
  }
  const wav = encodeWav(new Uint8Array(floatToPcm16(samples).buffer));
  let binary = '';
  for (let i = 0; i < wav.length; i += 0x8000) binary += String.fromCharCode(...wav.subarray(i, i + 0x8000));
  return btoa(binary);
}

const peak = (samples: Float32Array) => samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0);

/** `onLevel` runs for every 32 ms of sound, so it changes the meter directly instead of drawing the page again. */
export function useSolo(onLevel: (level: number, talking: boolean) => void) {
  const [saved, setSaved] = useState(load);
  const [status, say] = useState<Status>({ key: 'consent' });
  const [mic, setMic] = useState<'off' | 'starting' | 'on'>('off');
  const [talking, setTalking] = useState(false);
  const [hasSpeech, setHasSpeech] = useState(false);
  const [checking, setChecking] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [auto, setAuto] = useState(true);

  // The detector calls back outside React, so it reads the newest values here.
  const now = useRef({ saved, auto, checking });
  now.current.auto = auto;
  const memory = useRef(new SpeechMemory());
  const detector = useRef<Detector | null>(null);
  const nextSend = useRef(0);
  const alive = useRef(true);

  const update = useCallback((patch: Partial<Saved>) => {
    const next = { ...now.current.saved, ...patch };
    now.current.saved = next;
    setSaved(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // Storage is full or blocked: the page still works until it is closed.
    }
  }, []);

  const makeCards = useCallback(async () => {
    if (now.current.checking) return;
    if (!memory.current.hasSpeech) return say({ key: 'nothing_yet' });
    const speech = memory.current.take();
    now.current.checking = true;
    setChecking(true);
    say({ key: 'checking', values: { n: Math.round(memory.current.seconds) } });
    try {
      const known = now.current.saved.cards.slice(0, KNOWN_CARDS);
      const answer = await post<CardsAnswer>('/api/solo', { audio: wavBase64(speech.chunks), today: isoDay(new Date()), known: toKnown(known) });
      const time = clock();
      const { cards, added, updated } = addCards(now.current.saved.cards, known, answer, time, () => crypto.randomUUID());
      update({ cards, talk: answer.heard ? [...now.current.saved.talk, { time, text: answer.heard, mine: false }] : now.current.saved.talk });
      // Do not explain the same words twice.
      speech.done();
      setHasSpeech(memory.current.hasSpeech);
      nextSend.current = Date.now() + AFTER_SUCCESS_MS;
      say(added ? { key: 'cards_new', values: { n: added } }
        : updated ? { key: 'cards_updated', values: { n: updated } }
        : answer.heard ? { key: 'heard_no_card', values: { text: answer.heard.slice(0, 80) } }
        : { key: 'no_words' });
    } catch (error) {
      // The speech stays in the memory. Wait before trying again.
      nextSend.current = Date.now() + AFTER_FAILURE_MS;
      say(problem(error));
    }
    now.current.checking = false;
    setChecking(false);
  }, [update]);

  const stop = useCallback(async () => {
    const running = detector.current;
    detector.current = null;
    setMic('off');
    setTalking(false);
    onLevel(0, false);
    await running?.destroy();
  }, [onLevel]);

  const start = useCallback(async () => {
    setMic('starting');
    say({ key: 'starting' });
    memory.current = new SpeechMemory();
    setHasSpeech(false);
    nextSend.current = 0;
    try {
      const started = await listen((speech, chunk) => {
        if (!detector.current) return;
        const voice = speech > SURE;
        memory.current.hear(voice, chunk, now.current.checking);
        onLevel(Math.min(1, peak(chunk) * 2), voice);
        setTalking(memory.current.talking);
        setHasSpeech(memory.current.hasSpeech);
        if (now.current.auto && Date.now() > nextSend.current && memory.current.ready) void makeCards();
      });
      if (!alive.current) return void started.destroy();
      detector.current = started;
      setMic('on');
      say({ key: now.current.auto ? 'listening_auto' : 'listening_manual' });
    } catch (error) {
      setMic('off');
      say({ key: error instanceof DetectorMissing ? 'err_detector' : 'err_mic' });
    }
  }, [makeCards, onLevel]);

  // Leaving the page closes the microphone.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void detector.current?.destroy();
      detector.current = null;
    };
  }, []);

  const makeBoard = async () => {
    setDrawing(true);
    try {
      const { cards, talk } = now.current.saved;
      const board = await post<SoloBoard>('/api/board', boardNotes(cards, talk));
      update({ board: { ...board, used: talk.length } });
      say({ key: 'board_ready' });
    } catch (error) {
      say(problem(error));
    }
    setDrawing(false);
  };

  return {
    ...saved, status, mic, talking, checking, drawing, auto, say, makeCards, makeBoard,
    canAsk: !checking && (mic === 'on' || hasSpeech),
    toggleMic: () => void (mic === 'on' ? stop().then(() => say({ key: 'stopped' })) : start()),
    changeAuto: (next: boolean) => {
      setAuto(next);
      if (mic === 'on') say({ key: next ? 'listening_auto' : 'listening_manual' });
    },
    addNote: (text: string) => {
      update({ talk: [...now.current.saved.talk, { time: clock(), text, mine: true }] });
      say({ key: 'note_added' });
    },
    clear: () => {
      update(EMPTY);
      say({ key: mic === 'on' ? (auto ? 'listening_auto' : 'listening_manual') : 'consent' });
    },
  };
}
