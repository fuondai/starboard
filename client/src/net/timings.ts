// Timestamps of each voice turn on this device, for the ?debug=1 panel.
export type Mark = 'press' | 'interim' | 'release' | 'final' | 'card' | 'translation' | 'link';

export interface TurnTiming {
  key: string;
  own: boolean;
  cardId: string | null;
  marks: Partial<Record<Mark, number>>;
}

export class Timings {
  readonly turns: TurnTiming[] = [];
  private readonly releasedBy = new Map<string, number>();

  constructor(private readonly changed: () => void) {}

  private find(key: string): TurnTiming | undefined {
    return this.turns.find((t) => t.key === key);
  }

  press(turnId: string): void {
    this.turns.push({ key: turnId, own: true, cardId: null, marks: { press: performance.now() } });
    if (this.turns.length > 40) this.turns.shift();
    this.changed();
  }

  mark(turnId: string, mark: Mark): void {
    const turn = this.find(turnId);
    if (!turn || turn.marks[mark] !== undefined) return;
    turn.marks[mark] = performance.now();
    this.changed();
  }

  /** Someone else stopped talking: the start of the "release to card on this device" measurement. */
  remoteRelease(participantId: string): void {
    this.releasedBy.set(participantId, performance.now());
  }

  card(card: { id: string; turnId: string | null; authorId: string; status: string }, self: string | null): void {
    if (!card.turnId) return;
    let turn = this.turns.find((t) => t.cardId === card.id) ?? this.find(card.turnId);
    if (!turn) {
      const release = this.releasedBy.get(card.authorId);
      if (card.authorId === self || release === undefined) return;
      turn = { key: card.turnId, own: false, cardId: card.id, marks: { release } };
      this.turns.push(turn);
      if (this.turns.length > 40) this.turns.shift();
    }
    turn.cardId = card.id;
    turn.marks.card ??= performance.now();
    if (card.status === 'ready') turn.marks.translation ??= performance.now();
    this.changed();
  }

  links(links: { a: string; b: string; removed: boolean }[]): void {
    let touched = false;
    for (const turn of this.turns) {
      if (turn.marks.link !== undefined || !turn.cardId) continue;
      if (links.some((l) => !l.removed && l.b === turn.cardId)) {
        turn.marks.link = performance.now();
        touched = true;
      }
    }
    if (touched) this.changed();
  }
}

export function summarise(turns: TurnTiming[], from: Mark, to: Mark, own?: boolean) {
  const values = turns
    .filter((t) => (own === undefined || t.own === own) && t.marks[from] !== undefined && t.marks[to] !== undefined)
    .slice(-20)
    .map((t) => t.marks[to]! - t.marks[from]!)
    .sort((a, b) => a - b);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { median, worst: values[values.length - 1], count: values.length };
}
