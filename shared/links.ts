import type { Card, Link, LinkType, TreeIdea } from './types';

export const MIN_CONFIDENCE = 0.75;

export const linkId = (a: string, b: string): string => [a, b].sort().join('~');

export interface ProposedLink {
  targetId: string;
  type: LinkType;
  confidence: number;
}

/** Drops weak, unknown, self and user-removed links, and keeps the strongest one of each type. "builds" says more than "same". */
export function acceptLinks(
  proposed: ProposedLink[],
  cardId: string,
  knownIds: ReadonlySet<string>,
  existing: ReadonlyMap<string, Link>,
): Link[] {
  const accepted = new Map<string, Link>();
  const sure = proposed.filter((p) => p.confidence >= MIN_CONFIDENCE);
  const extended = new Set(sure.filter((p) => p.type === 'builds').map((p) => p.targetId));
  for (const p of sure.sort((x, y) => y.confidence - x.confidence)) {
    if ((p.type === 'same' && extended.has(p.targetId)) || p.targetId === cardId || !knownIds.has(p.targetId)) continue;
    const id = linkId(cardId, p.targetId);
    if (existing.get(id)?.removed || accepted.has(id) || [...accepted.values()].some((l) => l.type === p.type)) continue;
    accepted.set(id, { id, a: p.targetId, b: cardId, type: p.type, confidence: Math.min(1, p.confidence), removed: false });
  }
  return [...accepted.values()];
}

/** Someone who opens with plain agreement, and takes nothing back, is on the side of the idea before them. */
export const agrees = (english: string): boolean =>
  /^(yes,? )?(i (totally |fully |completely |also )?agree|agreed|good idea|great idea|same here)\b/i.test(english.trim()) && !/\b(but|however|except|although|though|instead)\b/i.test(english);

/** An AI answer is applied only if the card was not edited after the request was made. */
export const isCurrentRevision = (card: Pick<Card, 'revision'> | undefined, revision: number): boolean =>
  card !== undefined && card.revision === revision;

/** Very short remarks (greetings, fillers) carry no idea and are never linked. */
export const worthLinking = (text: string): boolean => text.trim().split(/\s+/).length >= 3;

const MAX_IDEAS = 25;

/**
 * Turns the AI's idea tree into a real tree: known entries once, in the order of the talk, each under an earlier one.
 * Between two cards the board decides, so the tree never says something else. `cut` holds the pairs people separated.
 */
export function cleanIdeas(
  ideas: TreeIdea[],
  entries: { id: string; kind: 'card' | 'chat' }[],
  links: ReadonlyMap<string, Link>,
  cut: ReadonlySet<string>,
): TreeIdea[] {
  const byId = new Map(ideas.map((i) => [i.id, i]));
  const kept = new Map<string, 'card' | 'chat'>();
  return entries.flatMap(({ id, kind }) => {
    const idea = byId.get(id);
    if (!idea || kept.size >= MAX_IDEAS) return [];
    const parentKind = idea.parentId === null ? undefined : kept.get(idea.parentId);
    kept.set(id, kind);
    const alone = { ...idea, parentId: null };
    if (!parentKind) return [alone];
    const pair = linkId(id, idea.parentId!);
    if (kind === 'chat' || parentKind === 'chat') return [cut.has(pair) ? alone : idea];
    const link = links.get(pair);
    return [!link || link.removed ? alone : { ...idea, relation: link.type === 'conflict' ? 'disagrees' : link.type }];
  });
}
