// Cards, idea links, chat and summary: everything that needs the text model.
import { randomUUID } from 'node:crypto';
import { cleanDate } from '../../shared/calendar';
import { withOriginal, type Texts } from '../../shared/languages';
import { currentTopicId, settledLinks } from '../../shared/layout';
import type { Tone } from '../../shared/rude';
import { decidedLinks, standing } from '../../shared/votes';
import { acceptLinks, agrees, cleanIdeas, isCurrentRevision, linkId, worthLinking } from '../../shared/links';
import type { Card, Choice, Message, TextStatus } from '../../shared/types';
import { AiError, type PlaceResult, type Provider } from '../ai/types';
import { TIMING } from '../config';
import { Fill, otherLangs } from './fill';
import { mapsSuggestion, preview, previews, searchWikipedia, unique } from '../suggest';
import type { Person, Room } from './room';

const MAX_CARDS = 400;
const MAX_MESSAGES = 1000;

const calm = (): Tone => ({ rude: [], attack: false });
const noTexts = (): Texts => ({ textVi: '', textEn: '', more: {} });

/** Counting words only works in languages that put spaces between them, so other ones are judged by the English text. */
const gist = (card: Card): string => (card.sourceLang === 'vi' ? card.text : card.textEn || card.text);

export const heading = (card: Card): Texts =>
  card.title.textEn ? card.title : { textVi: card.text.slice(0, 40), textEn: card.text.slice(0, 40), more: {} };

function failureStatus(error: unknown): TextStatus {
  const kind = error instanceof AiError ? error.kind : 'other';
  if (kind === 'no_key') return 'untranslated';
  return kind === 'rate_limit' ? 'delayed' : 'error';
}

/** Overloads and used-up quotas pass by themselves, so the card is tried again later. */
const passes = (error: unknown): boolean =>
  error instanceof AiError && ['rate_limit', 'unavailable', 'timeout', 'bad_response'].includes(error.kind);

export class Content {
  readonly fill: Fill;

  constructor(private readonly provider: Provider) {
    this.fill = new Fill(provider);
  }

  addCard(room: Room, author: Person, text: string, via: Card['via'], turnId: string | null): void {
    if (room.cards.size >= MAX_CARDS) return;
    const card: Card = {
      id: randomUUID(), turnId, authorId: author.id, authorName: author.name, color: author.color,
      country: author.country, sourceLang: author.lang, text, ...withOriginal(noTexts(), author.lang, text), title: noTexts(),
      status: 'translating', revision: 1, topicId: null, pinned: false,
      attachment: null, suggestions: [], googleQuery: '', question: false,
      important: false, urgent: false, start: '', marksPicked: false, choices: [], votes: {}, tone: calm(), createdAt: Date.now(), via,
    };
    room.setCard(card);
    void this.translateCard(room, card.id);
  }

  editCard(room: Room, cardId: string, text: string, authorId: string): void {
    const card = room.cards.get(cardId);
    if (!card || card.authorId !== authorId || card.text === text) return;
    card.text = text;
    card.revision++;
    Object.assign(card, withOriginal(noTexts(), card.sourceLang, text), { title: noTexts() });
    card.status = 'translating';
    card.suggestions = [];
    card.googleQuery = '';
    card.question = false;
    card.choices = [];
    // People voted on what it said before.
    card.votes = {};
    card.tone = calm();
    card.start = '';
    if (!card.marksPicked) card.important = card.urgent = false;
    // Old AI links no longer describe this text. Links a user removed stay remembered.
    for (const link of [...room.links.values()]) {
      if ((link.a === cardId || link.b === cardId) && !link.removed) room.deleteLink(link.id);
    }
    room.changedCard(card);
    room.broadcastLinks();
    void this.translateCard(room, cardId);
  }

  deleteCard(room: Room, cardId: string, authorId: string): void {
    if (this.own(room, cardId, authorId)) room.remove(cardId);
  }

  deleteMessage(room: Room, id: string, authorId: string): void {
    if (room.messages.some((m) => m.id === id && m.authorId === authorId)) room.remove(id);
  }

  retryCard(room: Room, cardId: string): void {
    const card = room.cards.get(cardId);
    if (!card || (card.status !== 'error' && card.status !== 'delayed')) return;
    card.status = 'translating';
    room.changedCard(card);
    void this.translateCard(room, cardId);
  }

  private async translateCard(room: Room, cardId: string, attempt = 0): Promise<void> {
    const card = room.cards.get(cardId);
    if (!card) return;
    const revision = card.revision;
    const context = [...room.cards.values()]
      .filter((c) => c.id !== cardId && c.createdAt <= card.createdAt)
      .slice(-5)
      .map((c) => `${c.authorName}: ${c.text}`);
    try {
      const result = await this.provider.idea({ text: card.text, speakerLang: card.sourceLang, langs: otherLangs(room.people.values()), context, terms: room.terms });
      if (!isCurrentRevision(room.cards.get(cardId), revision)) return;
      card.sourceLang = result.sourceLang;
      Object.assign(card, result.texts);
      card.title = result.title;
      card.tone = result.tone;
      card.status = 'ready';
    } catch (error) {
      if (!isCurrentRevision(room.cards.get(cardId), revision)) return;
      console.warn(`[translate] ${(error as Error).message}`);
      card.status = failureStatus(error);
      if (passes(error)) {
        this.later(attempt, () => {
          const waiting = isCurrentRevision(room.cards.get(cardId), revision) && (card.status === 'error' || card.status === 'delayed');
          if (waiting) void this.translateCard(room, cardId, attempt + 1);
        });
      }
    }
    room.changedCard(card);
    if (card.status === 'ready') {
      if (revision === 1) this.countForNotes(room);
      room.filing = room.filing.then(() => this.placeCard(room, card, revision));
      await room.filing;
      this.fill.soon(room);
    }
  }

  private later(attempt: number, run: () => void): void {
    const delay = TIMING.retryMs[attempt];
    if (delay) setTimeout(run, delay).unref();
  }

  /** Files the card under a topic and links it to the ideas it answers. */
  private async placeCard(room: Room, card: Card, revision: number, attempt = 0): Promise<void> {
    if (!isCurrentRevision(room.cards.get(card.id), revision)) return;
    const current = currentTopicId([...room.cards.values()]);
    if (!worthLinking(gist(card))) {
      if (current) room.fileCard(card, card.topicId ?? current);
      return;
    }
    const others = [...room.cards.values()].filter((c) => c.id !== card.id && c.topicId && c.status !== 'translating' && worthLinking(gist(c))).slice(-30);
    const topics = [...room.topics.values()];
    // Short ids cost less and are harder for the model to get wrong.
    const cardIds = new Map(others.map((c, i) => [`c${i + 1}`, c]));
    const topicIds = new Map(topics.map((t, i) => [`t${i + 1}`, t.id]));
    const shortTopic = (id: string | null) => [...topicIds].find(([, real]) => real === id)?.[0] ?? null;
    const view = (id: string, c: Card) => ({ id, topicId: shortTopic(c.topicId), author: c.authorName, textVi: c.textVi || c.text, textEn: c.textEn || c.text });
    const seen = new Map(others.map((c) => [c.id, c.revision]));
    try {
      const ask = () => this.provider.place(
        { ...view('new', card), topicId: null },
        [...cardIds].map(([id, c]) => view(id, c)),
        topics.map((t, i) => ({ ...t, id: `t${i + 1}` })),
      );
      // An overloaded model gets one more chance.
      const answer = await ask().catch(async (error) => {
        if (error instanceof AiError && ['no_key', 'bad_key', 'rate_limit'].includes(error.kind)) throw error;
        await new Promise((r) => setTimeout(r, 2500));
        return ask();
      });
      if (!isCurrentRevision(room.cards.get(card.id), revision)) return;
      card.question = answer.question;
      card.choices = answer.question ? answer.choices : [];
      card.start = cleanDate(answer.start);
      if (!card.marksPicked) Object.assign(card, { important: answer.important && !answer.question, urgent: answer.urgent });
      card.googleQuery = answer.googleQuery.trim().slice(0, 120);
      room.changedCard(card);
      if (!card.attachment) void this.suggest(room, card, revision, answer);
      const unchanged = new Set([...seen].filter(([id, rev]) => room.cards.get(id)?.revision === rev).map(([id]) => id));
      const proposed = answer.links.flatMap(({ type, ...l }) => (type === 'answer' ? [] : [{ ...l, type, targetId: cardIds.get(l.targetId)?.id ?? '' }]))
        // An open question has no side, and someone who changes their mind does not argue with themselves.
        .filter((l) => !card.question && !room.cards.get(l.targetId)?.question)
        .filter((l) => l.type !== 'conflict' || room.cards.get(l.targetId)?.authorId !== card.authorId);
      const before = others.at(-1)?.id;
      if (agrees(card.textEn)) for (const l of proposed) if (l.type === 'conflict' && l.targetId === before) l.type = 'same';
      const accepted = acceptLinks(proposed, card.id, unchanged, room.links);
      if (!card.pinned) {
        const linked = accepted.length ? room.cards.get(accepted[0].a)?.topicId : null;
        const chosen = linked ?? (answer.topicId ? topicIds.get(answer.topicId) : null);
        const title: Texts = { textVi: answer.titleVi.trim().slice(0, 80) || card.title.textVi, textEn: answer.titleEn.trim().slice(0, 80) || card.title.textEn, more: {} };
        const target = chosen && room.topics.has(chosen) ? chosen : card.topicId && attempt > 0 ? card.topicId : answer.topicId && current ? current : room.addTopic(title).id;
        room.fileCard(card, target);
      }
      // A link only makes sense inside one topic.
      const inside = accepted.filter((l) => room.cards.get(l.a)?.topicId === card.topicId);
      if (inside.length === 0) return;
      for (const link of inside) room.setLink(link);
      room.broadcastLinks();
    } catch (error) {
      console.warn(`[place] ${(error as Error).message}`);
      if (!card.topicId && isCurrentRevision(room.cards.get(card.id), revision)) {
        room.fileCard(card, current ?? room.addTopic(heading(card)).id);
      }
      // The card stands in the current topic for now; links and topic follow when the model answers again.
      if (passes(error)) this.later(attempt, () => (room.filing = room.filing.then(() => this.placeCard(room, card, revision, attempt + 1))));
    }
  }

  /** Looks for real pages and places. It never holds up the board, and finds nothing when the web is out of reach. */
  private async suggest(room: Room, card: Card, revision: number, answer: PlaceResult): Promise<void> {
    const place = answer.place.trim().slice(0, 120);
    if (!card.googleQuery && !place && answer.lookups.length === 0) return;
    try {
      const google = await this.provider.search(place || card.googleQuery, place !== '').catch(() => []);
      const pages = google.length ? await previews(google) : [];
      const found = pages.length ? pages : await searchWikipedia(answer.lookups.slice(0, 3));
      if (!isCurrentRevision(room.cards.get(card.id), revision)) return;
      card.suggestions = unique([...(place ? [mapsSuggestion(place)] : []), ...found]);
      room.changedCard(card);
    } catch (error) {
      console.warn(`[suggest] ${(error as Error).message}`);
    }
  }

  setMarks(room: Room, cardId: string, important: boolean, urgent: boolean): void {
    const card = room.cards.get(cardId);
    if (!card) return;
    Object.assign(card, { important, urgent, marksPicked: true });
    room.changedCard(card);
  }

  vote(room: Room, id: string, personId: string, choice: Choice | null): void {
    const entry = room.cards.get(id) ?? room.messages.find((m) => m.id === id);
    if (!entry) return;
    const { [personId]: _before, ...others } = entry.votes;
    entry.votes = choice ? { ...others, [personId]: choice } : others;
    if (room.cards.has(id)) room.changedCard(entry as Card);
    else room.changedMessage(entry as Message);
  }

  private own(room: Room, cardId: string, authorId: string): Card | null {
    const card = room.cards.get(cardId);
    return card && card.authorId === authorId ? card : null;
  }

  async attachLink(room: Room, cardId: string, url: string, authorId: string): Promise<void> {
    const card = this.own(room, cardId, authorId);
    if (!card) return;
    const known = card.suggestions.find((s) => s.url === url);
    // A page that cannot be read still becomes a plain link.
    const link = known ?? (await preview(url).catch(() => ({ title: new URL(url).hostname, note: '', url, source: new URL(url).hostname, image: null })));
    card.attachment = { kind: 'link', ...link };
    room.changedCard(card);
  }

  attachImage(room: Room, cardId: string, src: string, authorId: string): void {
    const card = this.own(room, cardId, authorId);
    if (!card) return;
    card.attachment = { kind: 'image', src };
    room.changedCard(card);
  }

  detach(room: Room, cardId: string, authorId: string): void {
    const card = this.own(room, cardId, authorId);
    if (!card?.attachment) return;
    card.attachment = null;
    room.changedCard(card);
  }

  /** A person corrects the AI: the card moves to another topic, or opens a new one. */
  moveCard(room: Room, cardId: string, topicId: string | null): void {
    const card = room.cards.get(cardId);
    if (!card || !card.topicId || topicId === card.topicId || (topicId && !room.topics.has(topicId))) return;
    card.pinned = true;
    room.fileCard(card, topicId ?? room.addTopic(heading(card)).id);
    const stale = [...room.links.values()].filter((l) => (l.a === cardId || l.b === cardId) && !l.removed && room.cards.get(l.a)?.topicId !== room.cards.get(l.b)?.topicId);
    for (const link of stale) room.setLink({ ...link, removed: true });
    if (stale.length) room.broadcastLinks();
    this.fill.soon(room);
  }

  removeLink(room: Room, id: string): void {
    const link = room.links.get(id);
    if (link && !link.removed) this.separate(room, link.a, link.b);
  }

  unlinkIdea(room: Room, id: string): void {
    const parentId = room.summary.data?.ideas.find((i) => i.id === id)?.parentId;
    if (parentId) this.separate(room, id, parentId);
  }

  /** Someone says that two ideas do not belong together. It counts on the board and in the tree, and is remembered. */
  private separate(room: Room, a: string, b: string): void {
    const pair = linkId(a, b);
    const link = room.links.get(pair);
    if (link) {
      room.setLink({ ...link, removed: true });
      room.broadcastLinks();
    } else {
      room.unlinked.add(pair);
      room.changedSettings();
    }
    const { data } = room.summary;
    if (!data) return;
    const ideas = data.ideas.map((i) => (i.parentId && linkId(i.id, i.parentId) === pair ? { ...i, parentId: null } : i));
    this.publishSummary(room, { ...room.summary, data: { ...data, ideas } });
  }

  addMessage(room: Room, author: Person, text: string): void {
    const message: Message = {
      id: randomUUID(), authorId: author.id, authorName: author.name, color: author.color, country: author.country, sourceLang: author.lang,
      text, ...withOriginal(noTexts(), author.lang, text), status: 'translating', revision: 1, votes: {}, tone: calm(), createdAt: Date.now(),
    };
    room.messages.push(message);
    if (room.messages.length > MAX_MESSAGES) room.messages.shift();
    room.changedMessage(message);
    void this.translateMessage(room, message);
  }

  editMessage(room: Room, id: string, text: string, authorId: string): void {
    const message = room.messages.find((m) => m.id === id);
    if (!message || message.authorId !== authorId || message.text === text) return;
    Object.assign(message, { text, ...withOriginal(noTexts(), message.sourceLang, text), votes: {}, tone: calm(), status: 'translating', revision: message.revision + 1 });
    room.changedMessage(message);
    void this.translateMessage(room, message);
  }

  retryMessage(room: Room, id: string): void {
    const message = room.messages.find((m) => m.id === id);
    if (!message || (message.status !== 'error' && message.status !== 'delayed')) return;
    message.status = 'translating';
    room.changedMessage(message);
    void this.translateMessage(room, message);
  }

  private async translateMessage(room: Room, message: Message, attempt = 0): Promise<void> {
    const { revision } = message;
    const context = room.messages.filter((m) => m !== message).slice(-5).map((m) => `${m.authorName}: ${m.text}`);
    try {
      const result = await this.provider.idea({ text: message.text, speakerLang: message.sourceLang, langs: otherLangs(room.people.values()), context, terms: room.terms });
      if (!isCurrentRevision(message, revision)) return;
      message.sourceLang = result.sourceLang;
      Object.assign(message, result.texts, { tone: result.tone });
      message.status = 'ready';
      if (revision === 1) this.countForNotes(room);
    } catch (error) {
      if (!isCurrentRevision(message, revision)) return;
      console.warn(`[chat] ${(error as Error).message}`);
      message.status = failureStatus(error);
      if (passes(error)) {
        this.later(attempt, () => {
          const waiting = isCurrentRevision(message, revision) && (message.status === 'error' || message.status === 'delayed');
          if (waiting) void this.translateMessage(room, message, attempt + 1);
        });
      }
    }
    room.changedMessage(message);
    this.fill.soon(room);
  }

  private countForNotes(room: Room): void {
    room.unsummarised++;
    this.scheduleNotes(room);
  }

  private scheduleNotes(room: Room): void {
    clearTimeout(room.notesTimer);
    if (room.unsummarised < TIMING.notesEvery) return;
    // The board's links are part of the notes, so cards that are still being filed go first.
    room.notesTimer = setTimeout(() => void room.filing.then(() => this.summarise(room, true)), TIMING.notesQuietMs);
    room.notesTimer.unref();
  }

  private publishSummary(room: Room, summary: Room['summary']): void {
    room.summary = summary;
    room.changedSummary();
    this.fill.soon(room);
  }

  /** Writes the notes and the idea tree. An automatic run that fails leaves the old ones, without a word. */
  async summarise(room: Room, automatic = false): Promise<void> {
    if (room.summary.status === 'working') return;
    const publish = (summary: Room['summary']) => this.publishSummary(room, summary);
    const cards = [...room.cards.values()];
    const links = [...room.links.values()];
    const people = room.publicPeople().filter((p) => p.online).length;
    const entries = [
      ...cards.map((c) => ({ kind: 'card' as const, createdAt: c.createdAt, id: c.id, author: c.authorName, textVi: c.textVi || c.text, textEn: c.textEn || c.text,
        ...(c.important && { important: true as const }), ...(c.urgent && { urgent: true as const }), ...(c.start && { due: c.start }) })),
      ...room.messages.map((m) => ({ kind: 'chat' as const, createdAt: m.createdAt, id: m.id, author: m.authorName, textVi: m.textVi || m.text, textEn: m.textEn || m.text })),
    ]
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-200)
      .map(({ createdAt: _at, ...entry }) => ({ ...entry, ...(standing([entry.id], cards, room.messages, links, people).agreed && { agreed: true as const }) }));
    if (this.provider.mode === 'none') return publish({ status: 'error', error: 'no_key', data: null });
    if (entries.length === 0) return publish({ status: 'error', error: 'empty', data: null });
    room.unsummarised = 0;
    publish({ status: 'working', error: null, data: room.summary.data });
    try {
      const settled = new Set([...settledLinks(cards, links), ...decidedLinks([...room.polls.values()], people)]);
      // Short ids cost less and are harder for the model to get wrong.
      const short = new Map(entries.map((e, i) => [e.id, `e${i + 1}`]));
      const real = (id: string) => entries[Number(id.slice(1)) - 1]?.id ?? '';
      const data = await this.provider.summary({
        entries: entries.map((e) => ({ ...e, id: short.get(e.id)! })),
        links: links
          .filter((l) => !l.removed && short.has(l.a) && short.has(l.b))
          .map(({ id, a, b, type }) => ({ a: short.get(a)!, b: short.get(b)!, type: settled.has(id) ? ('settled' as const) : type })),
      });
      for (const list of [data.proposals, data.disagreements, data.tasks]) {
        for (const item of list) item.sourceIds = item.sourceIds.map(real).filter(Boolean);
      }
      // What presses comes first.
      const weight = (task: { sourceIds: string[] }) => Math.max(0, ...task.sourceIds.map((id) => Number(room.cards.get(id)?.urgent ?? 0) * 2 + Number(room.cards.get(id)?.important ?? 0)));
      data.tasks.sort((a, b) => weight(b) - weight(a));
      data.ideas = data.ideas.map((i) => ({ ...i, id: real(i.id), parentId: i.parentId && real(i.parentId) }));
      data.ideas = cleanIdeas(data.ideas, entries, room.links, room.unlinked);
      publish({ status: 'ready', error: null, data });
    } catch (error) {
      console.warn(`[summary] ${(error as Error).message}`);
      const previous = room.summary.data;
      if (automatic) return publish({ status: previous ? 'ready' : 'idle', error: null, data: previous });
      const limited = error instanceof AiError && error.kind === 'rate_limit';
      publish({ status: 'error', error: limited ? 'rate_limit' : 'failed', data: previous });
    } finally {
      this.scheduleNotes(room);
    }
  }
}
