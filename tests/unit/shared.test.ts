import { describe, expect, it } from 'vitest';
import { arrange } from '../../shared/layout';
import type { Card, Link, Topic } from '../../shared/types';
import { acceptLinks, agrees, cleanIdeas, isCurrentRevision, linkId, worthLinking } from '../../shared/links';
import { Chunker, Resampler, RollingBuffer, decodeWav, encodeWav, floatToPcm16, peakRms } from '../../shared/pcm';
import { generateRoomCode, normalizeRoomCode } from '../../shared/roomCode';

describe('room codes', () => {
  it('generates the readable format without confusing characters', () => {
    for (let i = 0; i < 500; i++) {
      const code = generateRoomCode((max) => Math.floor(Math.random() * max));
      expect(code).toMatch(/^[A-Z]{3}-\d{4}-[A-Z]{2}$/);
      expect(code).not.toMatch(/[01OIL]/);
      expect(normalizeRoomCode(code)).toBe(code);
    }
  });
  it('tolerates case, spaces, dashes and a pasted link', () => {
    for (const input of ['ktm-4827-qx', ' KTM4827QX ', 'ktm 4827 qx', 'KTM\u20134827\u2014QX', 'http://localhost:3000/r/KTM-4827-QX?debug=1']) {
      expect(normalizeRoomCode(input)).toBe('KTM-4827-QX');
    }
  });
  it('rejects other input', () => {
    for (const input of ['', 'KTM-4827', 'KTM-0827-QX', 'OOO-2222-QX', 'KTM-4827-QXZ']) expect(normalizeRoomCode(input)).toBeNull();
  });
});

describe('audio', () => {
  const sine = (rate: number, frequency: number, seconds = 1) =>
    Float32Array.from({ length: rate * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * frequency * i) / rate));
  const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  const inBlocks = (resampler: Resampler, input: Float32Array) => {
    const out: number[] = [];
    for (let i = 0; i < input.length; i += 1024) out.push(...resampler.process(input.subarray(i, i + 1024)));
    return Float32Array.from(out);
  };

  it.each([48000, 44100, 32000, 16000, 8000])('resamples %i Hz to 16 kHz keeping length and level', (rate) => {
    const out = inBlocks(new Resampler(rate), sine(rate, 440));
    expect(Math.abs(out.length - 16000)).toBeLessThan(80);
    expect(rms(out.subarray(500, -500))).toBeCloseTo(0.3536, 2);
  });
  it('filters frequencies above 8 kHz instead of folding them into speech', () => {
    expect(rms(inBlocks(new Resampler(48000), sine(48000, 12000)).subarray(500))).toBeLessThan(0.02);
  });
  it('gives the same result for any block size', () => {
    const input = sine(48000, 1000, 1).subarray(0, 9000);
    const whole = new Resampler(48000).process(input);
    const pieces = inBlocks(new Resampler(48000), input);
    expect(pieces.length).toBe(whole.length);
    pieces.forEach((v, i) => expect(v).toBeCloseTo(whole[i], 5));
  });
  it('converts to PCM16 with clipping', () => {
    expect([...floatToPcm16(Float32Array.of(0, 1, -1, 2, -2))]).toEqual([0, 32767, -32768, 32767, -32768]);
  });
  it('writes and reads WAV', () => {
    const pcm = floatToPcm16(sine(16000, 300, 0.1));
    const wav = encodeWav(new Uint8Array(pcm.buffer));
    expect(wav.length).toBe(44 + pcm.byteLength);
    expect(Buffer.from(wav.subarray(0, 4)).toString()).toBe('RIFF');
    const back = decodeWav(wav);
    expect(back.sampleRate).toBe(16000);
    expect(back.samples.length).toBe(pcm.length);
    expect(back.samples[5]).toBeCloseTo(pcm[5] / 32768, 5);
  });
  it('chunks into 100 ms and keeps only the last 300 ms before a press', () => {
    const chunker = new Chunker(1600);
    expect(chunker.push(new Int16Array(4000)).map((c) => c.length)).toEqual([1600, 1600]);
    expect(chunker.flush()?.length).toBe(800);
    expect(chunker.flush()).toBeNull();
    const rolling = new RollingBuffer(4800);
    for (let i = 0; i < 10; i++) rolling.push(new Int16Array(1600).fill(i));
    const kept = rolling.take();
    expect(kept.length).toBe(4800);
    expect(kept[0]).toBe(7);
    expect(rolling.take().length).toBe(0);
  });
  it('tells silence from sound', () => {
    expect(peakRms(new Uint8Array(32000))).toBe(0);
    expect(peakRms(new Uint8Array(floatToPcm16(sine(16000, 300)).buffer))).toBeGreaterThan(0.3);
  });
});

describe('idea links', () => {
  const known = new Set(['a', 'b', 'c', 'd']);
  const propose = (targetId: string, confidence = 0.9) => ({ targetId, type: 'same' as const, confidence });
  it('has one id per pair', () => expect(linkId('b', 'a')).toBe(linkId('a', 'b')));
  it('drops weak, unknown and self links and keeps the strongest one of each type', () => {
    const accepted = acceptLinks(
      [propose('a', 0.74), propose('zz'), propose('n'), propose('b'), propose('b'), propose('c', 0.8), { ...propose('d', 0.76), type: 'conflict' }],
      'n', new Set([...known, 'n']), new Map(),
    );
    expect(accepted.map((l) => l.a)).toEqual(['b', 'd']);
  });
  it('keeps "builds" instead of "same" for one card, and one link of every type', () => {
    const typed = (targetId: string, type: 'same' | 'conflict' | 'builds', confidence: number) => ({ targetId, type, confidence });
    const accept = (...list: Parameters<typeof acceptLinks>[0]) => acceptLinks(list, 'n', known, new Map()).map((l) => `${l.a} ${l.type}`);
    expect(accept(typed('a', 'same', 0.95), typed('a', 'builds', 0.8))).toEqual(['a builds']);
    expect(accept(typed('a', 'same', 0.95), typed('a', 'builds', 0.4))).toEqual(['a same']);
    expect(accept(typed('a', 'same', 0.9), typed('b', 'conflict', 0.8), typed('c', 'builds', 0.85))).toEqual(['a same', 'c builds', 'b conflict']);
  });
  it('never restores a link that a user removed', () => {
    const removed: Link = { id: linkId('a', 'n'), a: 'a', b: 'n', type: 'same', confidence: 1, removed: true };
    expect(acceptLinks([propose('a')], 'n', known, new Map([[removed.id, removed]]))).toEqual([]);
  });
  it('ignores answers for an older revision', () => {
    expect(isCurrentRevision({ revision: 2 }, 1)).toBe(false);
    expect(isCurrentRevision({ revision: 2 }, 2)).toBe(true);
    expect(isCurrentRevision(undefined, 1)).toBe(false);
  });
  it('does not link very short remarks', () => {
    expect(worthLinking('Chào bạn')).toBe(false);
    expect(worthLinking('Nên khảo sát trước')).toBe(true);
  });
});

describe('board arrangement', () => {
  const topic = (id: string, createdAt: number) => ({ id, title: { textVi: id, textEn: id, more: {} }, createdAt }) as Topic;
  const card = (n: number, topicId: string | null, authorId = `p${n}`) => ({ id: `c${n}`, topicId, authorId, createdAt: n }) as Card;
  const link = (a: number, b: number, type: Link['type'], removed = false) => ({ id: `${a}~${b}`, a: `c${a}`, b: `c${b}`, type, removed }) as Link;
  const topics = [topic('t1', 1), topic('t2', 2)];

  it('gives every topic a column in the order the talk reached it, cards in spoken order', () => {
    const columns = arrange([card(3, 't1'), card(1, 't1'), card(2, 't2')], [], topics);
    expect(columns.map((c) => c.cardIds)).toEqual([['c1', 'c3'], ['c2']]);
  });
  it('never moves a card away from its place in the talk, and names the card it answers', () => {
    const [column] = arrange([1, 2, 3, 4].map((n) => card(n, 't1')), [link(1, 2, 'conflict'), link(4, 1, 'same')], topics);
    expect(column.cardIds).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(column.relations.get('c2')).toEqual([{ type: 'conflict', linkId: '1~2', targetId: 'c1', near: true, settled: false }]);
    expect(column.relations.get('c4')).toEqual([{ type: 'same', linkId: '4~1', targetId: 'c1', near: false, settled: false }]);
    expect(column.state).toBe('conflict');
  });
  it('settles a disagreement when one of the two people later takes the other side', () => {
    const cards = [card(1, 't1', 'minh'), card(2, 't1', 'huy'), card(3, 't1', 'sara'), card(4, 't1', 'huy')];
    const links = [link(1, 2, 'conflict'), link(1, 3, 'same')];
    expect(arrange(cards, links, topics)[0].state).toBe('conflict');
    const [column] = arrange(cards, [...links, link(3, 4, 'same')], topics);
    expect(column.state).toBe('settled');
    expect(column.relations.get('c2')![0].settled).toBe(true);
  });
  it('settles every disagreement around a card its author has given up', () => {
    const cards = [card(1, 't1', 'ali'), card(2, 't1', 'minh'), card(3, 't1', 'linh'), card(4, 't1', 'minh')];
    const [column] = arrange(cards, [link(1, 2, 'conflict'), link(2, 3, 'conflict'), link(3, 4, 'same')], topics);
    expect(column.state).toBe('settled');
  });
  it('says when a topic only has shared ideas', () => {
    expect(arrange([card(1, 't1'), card(2, 't1')], [link(1, 2, 'same')], topics)[0].state).toBe('agreed');
  });
  it('does not call it common ground when an idea is only taken further', () => {
    const [column] = arrange([card(1, 't1'), card(2, 't1')], [link(1, 2, 'builds')], topics);
    expect(column.state).toBeNull();
    expect(column.relations.get('c2')![0].type).toBe('builds');
  });
  it('ignores removed links and shows unfiled cards at the end of the current topic', () => {
    const columns = arrange([card(1, 't1'), card(2, 't2'), card(3, null)], [link(1, 2, 'same', true)], topics);
    expect(columns.map((c) => c.cardIds)).toEqual([['c1'], ['c2', 'c3']]);
  });
  it('works before the first topic exists', () => {
    expect(arrange([card(1, null), card(2, null)], [], []).map((c) => c.cardIds)).toEqual([['c1', 'c2']]);
  });
});

describe('idea tree', () => {
  const entry = (id: string, kind: 'card' | 'chat' = 'card') => ({ id, kind });
  it('hears plain agreement, but not a yes with a but', () => {
    expect(agrees("I agree, let's interview the students first.")).toBe(true);
    expect(agrees('I agree, but the map is too hard.')).toBe(false);
    expect(agrees('I disagree.')).toBe(false);
  });

  const idea = (id: string, parentId: string | null = null, relation: 'same' | 'builds' | 'disagrees' = 'same') => ({ id, parentId, relation, more: {}, textVi: id, textEn: id });
  const board = (a: string, b: string, type: Link['type'], removed = false) => new Map([[linkId(a, b), { id: linkId(a, b), a, b, type, removed } as Link]]);
  const shape = (...args: Parameters<typeof cleanIdeas>) => cleanIdeas(...args).map((i) => [i.id, i.parentId, i.relation]);

  it('drops unknown and repeated entries, follows the talk, and only hangs ideas under earlier ones', () => {
    const entries = [entry('a', 'chat'), entry('b', 'chat'), entry('c', 'chat')];
    const ideas = [idea('c', 'b'), idea('a', 'b'), idea('zz'), idea('b', 'b'), idea('c', 'zz')];
    expect(shape(ideas, entries, new Map(), new Set())).toEqual([['a', null, 'same'], ['b', null, 'same'], ['c', null, 'same']]);
    expect(shape([idea('c', 'a', 'builds'), idea('a')], entries, new Map(), new Set())).toEqual([['a', null, 'same'], ['c', 'a', 'builds']]);
  });
  it('lets the board decide between two cards', () => {
    const entries = [entry('a'), entry('b')];
    const ideas = [idea('a'), idea('b', 'a', 'same')];
    expect(shape(ideas, entries, board('a', 'b', 'conflict'), new Set())[1]).toEqual(['b', 'a', 'disagrees']);
    expect(shape(ideas, entries, board('a', 'b', 'same', true), new Set())[1][1]).toBeNull();
    expect(shape(ideas, entries, new Map(), new Set())[1][1]).toBeNull();
  });
  it('never brings back a pair with a chat message that someone separated', () => {
    const entries = [entry('a'), entry('b', 'chat')];
    expect(shape([idea('a'), idea('b', 'a')], entries, new Map(), new Set())[1][1]).toBe('a');
    expect(shape([idea('a'), idea('b', 'a')], entries, new Map(), new Set([linkId('b', 'a')]))[1][1]).toBeNull();
  });
});
