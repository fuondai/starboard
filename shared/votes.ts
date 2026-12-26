// Who stands behind an idea, and when that counts as the team's decision. An idea that one person brought up is only a proposal.
import { settledLinks } from './layout';
import type { Card, Choice, Link, Message, Poll } from './types';

export interface Standing {
  yes: Set<string>;
  no: Set<string>;
  /** More than half of the people here are for it, at least two, and nobody is against it. */
  agreed: boolean;
}

/** What people vote on, for the idea one or several entries hold. What they said counts too, unless they voted otherwise. */
export function standing(ids: string[], cards: Card[], messages: Message[], links: Link[], people: number): Standing {
  const said = new Map<string, Choice>();
  const voted = new Map<string, Choice>();
  const byId = new Map<string, Card | Message>([...cards, ...messages].map((e) => [e.id, e]));
  const settled = settledLinks(cards, links);
  const say = (who: string | undefined, choice: Choice) => {
    if (who && said.get(who) !== 'yes') said.set(who, choice);
  };
  const entries = ids.flatMap((id) => byId.get(id) ?? []);
  for (const entry of entries) {
    say(entry.authorId, 'yes');
    for (const [who, choice] of Object.entries(entry.votes)) if (voted.get(who) !== 'no') voted.set(who, choice);
  }
  for (const link of links) {
    const other = ids.includes(link.a) ? link.b : ids.includes(link.b) ? link.a : null;
    if (!other || link.removed || ids.includes(other)) continue;
    if (link.type === 'same') say(byId.get(other)?.authorId, 'yes');
    if (link.type === 'conflict' && !settled.has(link.id)) say(byId.get(other)?.authorId, 'no');
  }
  const all = [...new Map([...said, ...voted])];
  const side = (choice: Choice) => new Set(all.filter(([, c]) => c === choice).map(([who]) => who));
  const [yes, no] = [side('yes'), side('no')];
  return { yes, no, agreed: no.size === 0 && yes.size >= 2 && yes.size * 2 > people };
}

/** The option that has won: more than half of the people here chose it, or it leads when the poll is closed. */
export function pollWinner(poll: Poll, people: number): string | null {
  const count = (id: string) => Object.values(poll.votes).filter((v) => v === id).length;
  const [first, second] = poll.options.map((o) => ({ id: o.id, n: count(o.id) })).sort((a, b) => b.n - a.n);
  if (!first || first.n === 0 || first.n === second?.n) return null;
  return poll.closed || (first.n >= 2 && first.n * 2 > people) ? first.id : null;
}

/** Disagreements that the team has voted on. */
export const decidedLinks = (polls: Poll[], people: number): Set<string> =>
  new Set(polls.flatMap((p) => (p.source && pollWinner(p, people) ? [p.source] : [])));
