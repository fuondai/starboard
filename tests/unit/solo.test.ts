// Solo mode: the listening rules, repeats, calendar, page text, and the two routes with the simulated AI.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeProvider } from '../../server/ai/fake';
import { noKeyProvider } from '../../server/ai/index';
import { AiError, type Provider } from '../../server/ai/types';
import { cardsPrompt, soloRoutes } from '../../server/solo';
import { calendarLink, cleanDate, dateLabel, isUrgent } from '../../shared/calendar';
import { encodeWav } from '../../shared/pcm';
import {
  addCards, boardMarkdown, boardNotes, cleanBoard, SIZE, SpeechMemory, STEP, toKnown,
  type HeardCard, type SoloBoard, type SoloCard,
} from '../../shared/solo';

const both = (en: string, vi = en) => ({ en, vi });
const heard = (patch: Partial<HeardCard> = {}): HeardCard => ({
  original: 'quiz ngày mai', en: 'Quiz tomorrow', vi: 'Mai có quiz', important: true, urgent: false, action: both('Study', 'Ôn bài'),
  when: both('tomorrow', 'ngày mai'), where: 'C201', start: '2026-12-27T14:00', ...patch,
});
const saved = (id: string, patch: Partial<SoloCard> = {}): SoloCard => ({ ...heard(), id, time: '09:00', times: 1, changed: false, ...patch });

describe('speech memory', () => {
  const play = (memory: SpeechMemory, talking: boolean, seconds: number, busy = false) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) memory.hear(talking, new Float32Array(SIZE), busy);
  };
  it('is ready 4 seconds after the last word, and keeps no long silence', () => {
    const memory = new SpeechMemory();
    play(memory, true, 2);
    play(memory, false, 3.5);
    expect(memory.ready).toBe(false);
    play(memory, false, 0.7);
    expect(memory.ready).toBe(true);
    expect(memory.seconds).toBeLessThan(3.2);
  });
  it('is ready at a short pause once there are 15 seconds, and at 40 seconds without any pause', () => {
    const memory = new SpeechMemory();
    play(memory, true, 16);
    expect(memory.ready).toBe(false);
    play(memory, false, 0.7);
    expect(memory.ready).toBe(true);
    const long = new SpeechMemory();
    play(long, true, 41);
    expect(long.ready).toBe(true);
    play(long, true, 40);
    expect(long.seconds).toBeLessThanOrEqual(60);
  });
  it('forgets a short noise, but not while speech is being checked', () => {
    const memory = new SpeechMemory();
    play(memory, true, 0.1);
    play(memory, false, 5, true);
    expect(memory.seconds).toBeGreaterThan(0);
    play(memory, false, 0.1);
    expect(memory.seconds).toBe(0);
  });
  it('keeps speech until it was sent, and words spoken meanwhile', () => {
    const memory = new SpeechMemory();
    play(memory, true, 2);
    const speech = memory.take();
    play(memory, true, 1);
    expect(memory.seconds).toBeCloseTo(3, 1);
    speech.done();
    expect(memory.seconds).toBeCloseTo(1, 1);
    expect(memory.hasSpeech).toBe(true);
  });
});

describe('cards', () => {
  it('updates a repeated point, counts it and notices a new date', () => {
    const old = [saved('a'), saved('b', { en: 'Bring a laptop', start: '' })];
    const answer = { heard: '', cards: [{ ...heard({ action: both(''), where: '', start: '2026-12-28T15:00' }), sameAs: 1 }] };
    const { cards, added, updated } = addCards(old, old, answer, '10:00', () => 'new');
    expect([added, updated]).toEqual([0, 1]);
    expect(cards.map((c) => c.id)).toEqual(['a', 'b']);
    expect(cards[0]).toMatchObject({ times: 2, changed: true, time: '10:00', where: 'C201', action: both('Study', 'Ôn bài'), start: '2026-12-28T15:00' });
  });
  it('puts new points on top, the most important first, and treats an unknown number as new', () => {
    const answer = { heard: '', cards: [{ ...heard({ en: 'first' }), sameAs: 0 }, { ...heard({ en: 'second' }), sameAs: 9 }] };
    let n = 0;
    const { cards } = addCards([saved('a')], [saved('a')], answer, '10:00', () => `n${n++}`);
    expect(cards.map((c) => c.en)).toEqual(['first', 'second', 'Quiz tomorrow']);
  });
  it('sends at most 20 known cards', () => {
    const known = toKnown(Array.from({ length: 25 }, (_, i) => saved(`${i}`)));
    expect(known).toHaveLength(20);
    expect(known[0]).toEqual({ number: 1, en: 'Quiz tomorrow', action: 'Study', when: 'tomorrow', where: 'C201', start: '2026-12-27T14:00' });
  });
  it.each([['2026-12-27', '2026-12-27'], ['2026-12-27T14:00', '2026-12-27T14:00'], ['2026-12-27T14:00:00', '2026-12-27T14:00'], ['2026-02-30', ''], ['2026-12-27T25:00', ''], ['next week', ''], ['', '']])(
    'cleans the date %j', (text, result) => expect(cleanDate(text)).toBe(result));
  it('fills in Google Calendar with one hour, or a whole day', () => {
    const query = (start: string) => new URL(calendarLink({ title: 'Ôn bài', start, place: 'C201', details: '' })).searchParams;
    const timed = query('2026-12-31T23:30');
    expect(timed.get('dates')).toBe('20261231T233000/20270101T003000');
    expect(timed.get('text')).toBe('Ôn bài');
    expect(timed.get('location')).toBe('C201');
    expect(query('2026-12-31').get('dates')).toBe('20261231/20270101');
    expect(dateLabel('2026-12-31T23:30', 'en')).toBe('Thu 31/12, 23:30');
  });
  it('is urgent within a day, never after the date has passed', () => {
    const now = Date.parse('2026-12-26T14:00:00+07:00');
    const urgent = (start: string, said = false) => isUrgent({ start, urgent: said }, now);
    expect([urgent('2026-12-27T13:59'), urgent('2026-12-27'), urgent('2026-12-26'), urgent('', true), urgent('2026-12-30', true)]).toEqual([true, true, true, true, true]);
    expect([urgent('2026-12-27T14:01'), urgent('2026-12-28'), urgent('2026-12-26T13:00', true), urgent('')]).toEqual([false, false, false, false]);
  });
  it('drops the urgent mark when the point moves to a new time', () => {
    const merge = (patch: Partial<HeardCard>) => addCards([saved('a', { urgent: true })], [saved('a')], { heard: '', cards: [{ ...heard(patch), sameAs: 1 }] }, '', () => '').cards[0].urgent;
    expect(merge({})).toBe(false);
    expect(merge({ when: both('') })).toBe(true);
  });
});

describe('whiteboard', () => {
  const item = (label: string, parent = 0, value = 0) => ({ label: both(label), note: null, value, parent });
  const board = (patch: Partial<SoloBoard>): SoloBoard => ({ title: both('T'), sections: [{ heading: both('H'), points: [both('p')] }], diagram: 'none', diagramTitle: both('D'), unit: '', items: [], ...patch });
  it('repairs branches and drops diagrams that cannot be drawn', () => {
    expect(cleanBoard(board({ diagram: 'tree', items: [item('a', 1), item('b', 1), item('c', 9)] })).items.map((i) => i.parent)).toEqual([0, 1, 0]);
    expect(cleanBoard(board({ diagram: 'bars', items: [item('a'), item('b', 0, -3)] })).diagram).toBe('none');
    expect(cleanBoard(board({ diagram: 'steps' })).diagram).toBe('none');
    expect(cleanBoard(board({ sections: [{ heading: both('H'), points: [] }] })).sections).toEqual([]);
  });
  it('writes Markdown for every diagram', () => {
    const text = (patch: Partial<SoloBoard>) => boardMarkdown(board(patch), 'en');
    expect(text({ diagram: 'steps', items: [item('a'), item('b')] })).toBe('# T\n\n## D\n1. a\n2. b\n\n## H\n- p');
    expect(text({ diagram: 'tree', items: [item('a'), item('b', 1), item('c', 2)] })).toContain('- a\n  - b\n    - c');
    expect(text({ diagram: 'bars', unit: '%', items: [item('Exam', 0, 60)] })).toContain('- Exam: 60%');
  });
  it('marks the notes a student wrote', () => {
    expect(boardNotes([], [{ time: '', text: 'x', mine: true }, { time: '', text: 'y', mine: false }]).heard).toEqual(["Student's own note: x", 'y']);
  });
});

describe('routes', () => {
  const open: (() => void)[] = [];
  afterEach(() => open.splice(0).forEach((close) => close()));
  const serve = async (provider: Provider) => {
    const server = createServer(express().use(soloRoutes(provider)));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    open.push(() => server.close());
    return async (path: string, body: unknown) => {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    };
  };
  const audio = Buffer.from(encodeWav(new Uint8Array(3200))).toString('base64');

  it('tells the AI the calendar and the known cards', () => {
    expect(cardsPrompt('2026-12-26', [])).toContain('Saturday 2026-12-26\nSunday 2026-12-27');
    expect(cardsPrompt('2026-12-26', [])).toContain('Cards on the board: none');
  });
  it('makes a card, then recognises the repeat', async () => {
    const post = await serve(new FakeProvider());
    const first = await post('/api/solo', { audio, today: '2026-12-26', known: [] });
    expect(first.body.cards[0]).toMatchObject({ start: '2026-12-27T14:00', where: 'C201', sameAs: 0 });
    const again = await post('/api/solo', { audio, today: '2026-12-26', known: toKnown([saved('a')]) });
    expect(again.body.cards[0]).toMatchObject({ start: '2026-12-28T15:00', sameAs: 1 });
  });
  it('takes a full minute of speech, and rejects what is not a WAV file or not complete', async () => {
    const post = await serve(new FakeProvider());
    const minute = Buffer.from(encodeWav(new Uint8Array(60 * 32000))).toString('base64');
    expect((await post('/api/solo', { audio: minute, today: '2026-12-26', known: [] })).status).toBe(200);
    for (const body of [{ audio: 'AAAA'.repeat(50), today: '2026-12-26', known: [] }, { audio, today: 'today', known: [] }, { audio }]) {
      expect(await post('/api/solo', body)).toEqual({ status: 400, body: { error: 'bad_request' } });
    }
    expect((await post('/api/solo', { audio: 'A'.repeat(6_000_000) })).body).toEqual({ error: 'bad_request' });
    expect((await post('/api/board', { cards: [], heard: [] })).status).toBe(400);
  });
  it('makes a page from notes', async () => {
    const post = await serve(new FakeProvider());
    const { body } = await post('/api/board', { cards: [], heard: ['x'] });
    expect(body).toMatchObject({ diagram: 'steps' });
    expect(body.items).toHaveLength(3);
  });
  it('says why the AI did not answer', async () => {
    expect(await (await serve(noKeyProvider()))('/api/board', { cards: [], heard: ['x'] })).toEqual({ status: 503, body: { error: 'no_key' } });
    for (const [kind, status, error] of [['rate_limit', 429, 'rate_limit'], ['unavailable', 503, 'busy']] as const) {
      const provider = new FakeProvider();
      provider.structured = async () => { throw new AiError(kind, 'x'); };
      expect(await (await serve(provider))('/api/solo', { audio, today: '2026-12-26', known: [] })).toEqual({ status, body: { error } });
    }
  });
});
