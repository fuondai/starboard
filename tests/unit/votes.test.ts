import { describe, expect, it } from 'vitest';
import type { Card, Link, Message, Poll } from '../../shared/types';
import { decidedLinks, pollWinner, standing } from '../../shared/votes';

const card = (n: number, authorId: string, votes: Card['votes'] = {}) => ({ id: `c${n}`, authorId, votes, createdAt: n }) as Card;
const link = (a: number, b: number, type: Link['type']) => ({ id: `${a}~${b}`, a: `c${a}`, b: `c${b}`, type, confidence: 1, removed: false }) as Link;
const poll = (votes: Poll['votes'], closed = false) => ({ id: 'p', source: '1~2', options: [{ id: 'x' }, { id: 'y' }], votes, closed }) as Poll;

describe('votes', () => {
  it('never calls one person\'s idea agreed', () => {
    expect(standing(['c1'], [card(1, 'linh')], [], [], 1).agreed).toBe(false);
    expect(standing(['c1'], [card(1, 'linh')], [], [], 3).agreed).toBe(false);
  });
  it('needs more than half of the people and nobody against', () => {
    expect(standing(['c1'], [card(1, 'linh', { ali: 'yes' })], [], [], 3).agreed).toBe(true);
    expect(standing(['c1'], [card(1, 'linh', { ali: 'yes' })], [], [], 4).agreed).toBe(false);
    expect(standing(['c1'], [card(1, 'linh', { ali: 'yes', minh: 'no' })], [], [], 3).agreed).toBe(false);
  });
  it('counts what people said, unless they voted otherwise', () => {
    const cards = [card(1, 'linh'), card(2, 'ali')];
    expect(standing(['c1'], cards, [], [link(1, 2, 'same')], 2).agreed).toBe(true);
    expect([...standing(['c1'], cards, [], [link(1, 2, 'conflict')], 2).no]).toEqual(['ali']);
    expect(standing(['c1'], [card(1, 'linh', { ali: 'yes' }), card(2, 'ali')], [], [link(1, 2, 'conflict')], 2).agreed).toBe(true);
  });
  it('works for chat messages and removed links', () => {
    const message = { id: 'm1', authorId: 'ali', votes: { linh: 'yes' }, createdAt: 1 } as unknown as Message;
    expect(standing(['m1'], [], [message], [], 2).agreed).toBe(true);
    expect(standing(['c1'], [card(1, 'linh'), card(2, 'ali')], [], [{ ...link(1, 2, 'same'), removed: true }], 2).agreed).toBe(false);
  });
  it('finds the winner of a poll', () => {
    expect(pollWinner(poll({ a: 'x' }), 3)).toBeNull();
    expect(pollWinner(poll({ a: 'x', b: 'x' }), 3)).toBe('x');
    expect(pollWinner(poll({ a: 'x', b: 'y' }, true), 3)).toBeNull();
    expect(pollWinner(poll({ a: 'y' }, true), 3)).toBe('y');
    expect([...decidedLinks([poll({ a: 'x', b: 'x' })], 3)]).toEqual(['1~2']);
  });
});
