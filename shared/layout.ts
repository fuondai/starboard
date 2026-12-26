// The one rule of the board. A column is a topic, and inside a column the talk runs from top to bottom in
// the order it was spoken. A card that agrees with, disagrees with or takes further an earlier one says so, and names it.
import type { Card, Link, LinkType, Topic } from './types';

export interface Relation {
  type: LinkType;
  linkId: string;
  /** The earlier card this one agrees with, disagrees with or takes further. */
  targetId: string;
  /** The earlier card stands right above. */
  near: boolean;
  /** A disagreement that ended because one side later agreed with the other. */
  settled: boolean;
}

export interface Column {
  topic: Topic | null;
  cardIds: string[];
  /** By card id. */
  relations: Map<string, Relation[]>;
  state: 'agreed' | 'conflict' | 'settled' | null;
}

const byTime = (a: { createdAt: number }, b: { createdAt: number }) => a.createdAt - b.createdAt;

/** The topic the team is on now: the one that got the newest card. */
export function currentTopicId(cards: Card[]): string | null {
  return [...cards].sort(byTime).findLast((c) => c.topicId !== null)?.topicId ?? null;
}

/** `decided` holds the disagreements the team has voted on. */
export function arrange(allCards: Card[], allLinks: Link[], allTopics: Topic[], decided: ReadonlySet<string> = new Set()): Column[] {
  const topics = [...allTopics].sort(byTime);
  const known = new Set(topics.map((t) => t.id));
  const current = currentTopicId(allCards.filter((c) => c.topicId === null || known.has(c.topicId)));
  const home = (card: Card) => (card.topicId && known.has(card.topicId) ? card.topicId : current);
  const slots: (Topic | null)[] = topics.length ? topics : [null];
  return slots
    .map((topic) => column(topic, allCards.filter((c) => home(c) === (topic?.id ?? null)).sort(byTime), allLinks, decided))
    .filter((c) => c.cardIds.length > 0);
}

function column(topic: Topic | null, cards: Card[], allLinks: Link[], decided: ReadonlySet<string>): Column {
  const order = new Map(cards.map((c, i) => [c.id, i]));
  const links = allLinks.filter((l) => !l.removed && order.has(l.a) && order.has(l.b));
  const settled = new Set([...settledLinks(cards, links), ...decided]);
  const relations = new Map<string, Relation[]>();
  for (const link of links) {
    const [targetId, id] = order.get(link.a)! < order.get(link.b)! ? [link.a, link.b] : [link.b, link.a];
    const near = order.get(id)! - order.get(targetId)! === 1;
    relations.set(id, [...(relations.get(id) ?? []), { type: link.type, linkId: link.id, targetId, near, settled: settled.has(link.id) }]);
  }
  const conflicts = links.filter((l) => l.type === 'conflict');
  return {
    topic, cardIds: cards.map((c) => c.id), relations,
    state: conflicts.some((l) => !settled.has(l.id)) ? 'conflict' : conflicts.length ? 'settled' : links.some((l) => l.type === 'same') ? 'agreed' : null,
  };
}

/**
 * Ids of the disagreements that are over. Someone who later agrees with a card that opposed theirs has given
 * up their own card, and with it every disagreement around that card.
 */
export function settledLinks(cards: Card[], links: Link[]): Set<string> {
  const sorted = [...cards].sort(byTime);
  const order = new Map(sorted.map((c, i) => [c.id, i]));
  const byId = new Map(sorted.map((c) => [c.id, c]));
  const leader = new Map(sorted.map((c) => [c.id, c.id]));
  const find = (id: string): string => (leader.get(id) === id ? id : find(leader.get(id)!));
  const live = links.filter((l) => !l.removed && byId.has(l.a) && byId.has(l.b));
  for (const link of live) if (link.type === 'same') leader.set(find(link.b), find(link.a));
  const conflicts = live.filter((l) => l.type === 'conflict');
  const givenUp = (id: string): boolean => {
    const mine = byId.get(id)!;
    return conflicts.some((l) => {
      if (l.a !== id && l.b !== id) return false;
      const other = byId.get(l.a === id ? l.b : l.a)!;
      const after = Math.max(order.get(id)!, order.get(other.id)!);
      return other.authorId !== mine.authorId
        && sorted.some((c) => c.authorId === mine.authorId && order.get(c.id)! > after && find(c.id) === find(other.id));
    });
  };
  return new Set(conflicts.filter((l) => givenUp(l.a) || givenUp(l.b)).map((l) => l.id));
}
