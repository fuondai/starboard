/** Collects the text of one talk turn. After close(), late or duplicate pieces are rejected. */
export class TurnTranscript {
  private final = '';
  private interim = '';
  done = false;

  addInterim(text: string): boolean {
    if (this.done) return false;
    this.interim = text;
    return true;
  }

  addFinal(text: string): boolean {
    if (this.done) return false;
    this.final = joinPieces(this.final, text);
    this.interim = '';
    return true;
  }

  /** True while there is interim text that has not become final. */
  get pending(): boolean {
    return this.interim !== '';
  }

  get finalText(): string {
    return this.final.trim();
  }

  get preview(): string {
    return joinPieces(this.final, this.interim).trim();
  }

  /** Returns true only for the first call. */
  close(): boolean {
    if (this.done) return false;
    this.done = true;
    return true;
  }
}

export function joinPieces(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  if (/\s$/.test(a) || /^[\s.,!?;:…)]/.test(b)) return a + b;
  return `${a} ${b}`;
}
