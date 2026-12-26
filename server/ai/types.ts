import type { Part } from '@google/genai';
import type { z } from 'zod';
import type { Lang, LinkType, ProviderMode, SummaryData, Texts, Topic } from '../../shared/types';
import type { Tone } from '../../shared/rude';
import type { ProposedLink } from '../../shared/links';

export interface LiveHandlers {
  onInterim(text: string): void;
  onFinal(text: string, finished: boolean): void;
  onTurnComplete(): void;
  /** The server announced that it will close this session soon. */
  onGoAway?(): void;
  /** Called once when the session can no longer be used (not called after close()). */
  onDead(error: AiError): void;
}

export interface LiveConnection {
  ready: Promise<void>;
  startActivity(): void;
  sendAudio(pcm: Buffer): void;
  endActivity(): void;
  close(): void;
}

export interface LiveOptions {
  lang: Lang;
  vocabulary: string[];
}

export interface IdeaInput {
  text: string;
  speakerLang: Lang;
  /** Languages to write it in besides Vietnamese and English. */
  langs: Lang[];
  context: string[];
  terms: string[];
}

export interface IdeaResult {
  sourceLang: Lang;
  /** The remark in every language, its own included. */
  texts: Texts;
  title: Texts;
  tone: Tone;
}

export interface LinkCard {
  id: string;
  topicId: string | null;
  author: string;
  textVi: string;
  textEn: string;
}

export interface PlaceResult {
  /** An existing topic id, or null for a new topic with the titles below. */
  topicId: string | null;
  titleVi: string;
  titleEn: string;
  /** "answer" keeps question and answer apart from agreement; the board does not draw it. */
  links: (Omit<ProposedLink, 'type'> & { type: LinkType | 'answer' })[];
  question: boolean;
  choices: Texts[];
  important: boolean;
  urgent: boolean;
  start: string;
  googleQuery: string;
  /** Names of Wikipedia articles, used when Google Search is not available. */
  lookups: string[];
  /** A Google Maps search, or empty. */
  place: string;
}

export interface SummaryInput {
  entries: { id: string; kind: 'card' | 'chat'; author: string; textVi: string; textEn: string; important?: true; urgent?: true; agreed?: true; due?: string }[];
  links: { a: string; b: string; type: LinkType | 'settled' }[];
}

export interface Provider {
  readonly mode: ProviderMode;
  openLive(options: LiveOptions, handlers: LiveHandlers): LiveConnection;
  transcribe(wav: Uint8Array, options: LiveOptions): Promise<string>;
  idea(input: IdeaInput): Promise<IdeaResult>;
  /** Finds the topic of a card and the earlier cards it agrees or disagrees with. */
  place(card: LinkCard, others: LinkCard[], topics: Topic[]): Promise<PlaceResult>;
  /** Addresses of pages (Google Search) or places (Google Maps); empty when there is no access. */
  search(query: string, inMaps: boolean): Promise<string[]>;
  /** One answer in the shape of the schema, for Solo mode. */
  structured<T>(kind: 'soloCards' | 'soloBoard', system: string, parts: Part[], schema: z.ZodType<T>): Promise<T>;
  /** Short texts in other languages, in the same order. */
  translate(texts: string[], langs: Lang[]): Promise<Texts['more'][]>;
  summary(input: SummaryInput): Promise<SummaryData>;
}

export type AiErrorKind = 'no_key' | 'bad_key' | 'not_found' | 'rate_limit' | 'unavailable' | 'timeout' | 'bad_response' | 'other';

export class AiError extends Error {
  constructor(readonly kind: AiErrorKind, message: string) {
    super(message);
  }
}
