import type { Lang, Texts } from './languages';
import type { Tone } from './rude';

export type { Lang, Texts };
export type VoiceMode = 'same_room' | 'remote';
export type LinkType = 'same' | 'conflict' | 'builds';
export type TextStatus = 'translating' | 'ready' | 'error' | 'delayed' | 'untranslated';
export type ProviderMode = 'gemini' | 'fake' | 'none';
export type VoiceTransportKind = 'livekit' | 'mesh';

export const MAX_PEOPLE = 6;
export const CARD_WIDTH = 316;

export interface Participant {
  id: string;
  name: string;
  lang: Lang;
  /** Two letters, for the flag, or empty. */
  country: string;
  color: number;
  /** Changes on every new connection; used to set up voice connections again. */
  seq: number;
  online: boolean;
  speaking: boolean;
  handAt: number | null;
}

/** A real page or place from the web that fits an idea. */
export interface Suggestion {
  title: string;
  note: string;
  url: string;
  /** Where it comes from, for example "figma.com" or "Google Maps". */
  source: string;
  image: string | null;
}

/** What a person has put on their card: a page from the web, or their own image. */
export type Attachment = ({ kind: 'link' } & Suggestion) | { kind: 'image'; src: string };

export interface Card extends Texts {
  id: string;
  turnId: string | null;
  authorId: string;
  authorName: string;
  country: string;
  color: number;
  sourceLang: Lang;
  /** What was said or typed, in the source language. */
  text: string;
  /** A short heading. */
  title: Texts;
  status: TextStatus;
  revision: number;
  /** null until the AI has filed the card; it then shows at the end of the current topic. */
  topicId: string | null;
  /** Filed by hand, so the AI leaves it there. */
  pinned: boolean;
  attachment: Attachment | null;
  /** Found on the web for this idea; only its author is asked to pick one. */
  suggestions: Suggestion[];
  /** What to type into Google to find out more about this idea. */
  googleQuery: string;
  /** Only asks an open question, so nobody can agree or disagree with it. */
  question: boolean;
  /** The team must do, bring, attend, decide or remember this. */
  important: boolean;
  /** Due within about a day, or said to be pressing. */
  urgent: boolean;
  /** The day or time that was said, in Vietnam time (see calendar.ts), or empty. */
  start: string;
  /** Someone set the marks by hand, so the AI leaves them. */
  marksPicked: boolean;
  /** Answers people can choose from, when this card is a question that calls for a vote. */
  choices: Texts[];
  votes: Votes;
  tone: Tone;
  createdAt: number;
  via: 'live' | 'fallback' | 'typed';
}

export type Choice = 'yes' | 'no';
/** By person. */
export type Votes = Record<string, Choice>;

/** A text as somebody wrote it, with its translations. */
export interface Wording extends Texts {
  text: string;
}

export interface Poll {
  id: string;
  /** The disagreement (link id) or the question (card id) it is about, if any. */
  source: string | null;
  /** The column it stands in. */
  topicId: string | null;
  authorId: string;
  authorName: string;
  color: number;
  country: string;
  question: Wording;
  options: (Wording & { id: string })[];
  /** Person id to option id. */
  votes: Record<string, string>;
  closed: boolean;
  createdAt: number;
}

/** One question the team is discussing. Each topic is a column on the board. */
export interface Topic {
  id: string;
  title: Texts;
  createdAt: number;
}

export interface Link {
  id: string;
  a: string;
  b: string;
  type: LinkType;
  confidence: number;
  removed: boolean;
}

export interface Message extends Texts {
  id: string;
  authorId: string;
  authorName: string;
  country: string;
  color: number;
  sourceLang: Lang;
  text: string;
  status: TextStatus;
  revision: number;
  votes: Votes;
  tone: Tone;
  createdAt: number;
}

export interface SummaryItem extends Texts {
  sourceIds: string[];
}

export interface SummaryTask extends SummaryItem {
  owner: string | null;
  deadline: Texts | null;
}

/** One idea of the talk, from a card or a chat message, under the idea it answers. */
export interface TreeIdea extends Texts {
  /** Id of the card or message. */
  id: string;
  parentId: string | null;
  relation: 'same' | 'builds' | 'disagrees';
}

export interface SummaryData {
  overview: Texts;
  /** A parent always comes before its children. */
  ideas: TreeIdea[];
  /** What was put forward. Whether the team agrees is counted from the votes, see votes.ts. */
  proposals: SummaryItem[];
  disagreements: SummaryItem[];
  tasks: SummaryTask[];
}

export interface Summary {
  status: 'idle' | 'working' | 'ready' | 'error';
  error: 'no_key' | 'empty' | 'rate_limit' | 'failed' | null;
  data: SummaryData | null;
}

export interface RoomSnapshot {
  id: string;
  voiceMode: VoiceMode;
  voiceTransport: VoiceTransportKind;
  terms: string[];
  participants: Participant[];
  topics: Topic[];
  cards: Card[];
  links: Link[];
  messages: Message[];
  polls: Poll[];
  summary: Summary;
}

export type SpeechState = 'off' | 'connecting' | 'ready' | 'bad_key' | 'error';
export type TurnOutcome = 'done' | 'empty' | 'failed' | 'busy' | 'no_key' | 'cancelled';
