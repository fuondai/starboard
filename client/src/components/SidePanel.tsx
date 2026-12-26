import { useEffect, useRef, useState, type FormEvent } from 'react';
import { textIn, type Texts } from '../../../shared/languages';
import type { Lang, Message, SummaryItem, SummaryTask, Wording } from '../../../shared/types';
import { linkId } from '../../../shared/links';
import { decidedLinks, pollWinner, standing } from '../../../shared/votes';
import { translator, type T } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { usePrefs } from '../prefs';
import { clock } from './CardView';
import type { PanelTab } from './Dock';
import { Attack } from './Attack';
import { ConfirmDelete } from './ConfirmDelete';
import { DiagramTab } from './DiagramTab';
import { AuthorFlag } from './Flag';
import { CloseIcon, SendIcon } from './icons';
import { IdeaTree } from './IdeaTree';
import { VoteButtons } from './Votes';
import { personStyle, Planet } from './Planet';

/** One line of the chat. Its author can correct it, and it is then translated again. */
function ChatMessage({ message: m, t, lang, mine }: { message: Message; t: T; lang: Lang; mine: boolean }) {
  const { hideOriginals } = usePrefs();
  const [draft, setDraft] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const translated = textIn(m, lang);
  const save = () => {
    const text = draft?.trim();
    if (text) session.send({ type: 'edit_message', messageId: m.id, text });
    setDraft(null);
  };
  return (
    <div className="message" data-testid="message" style={personStyle(m.color)}>
      <header>
        <Planet color={m.color} size={18} />
        <strong className="person">{m.authorName}</strong>
        <AuthorFlag by={m} />
        <time>{clock(m.createdAt, lang)}</time>
        {mine && draft === null && <button type="button" className="card-action" onClick={() => setDraft(session.written(m.id))}>{t('edit')}</button>}
        {mine && draft === null && <button type="button" className="card-action" onClick={() => setDeleting(true)}>{t('delete')}</button>}
      </header>
      {draft !== null ? (
        <input
          value={draft}
          autoFocus
          maxLength={1000}
          aria-label={t('edit')}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) save();
            if (e.key === 'Escape') setDraft(null);
          }}
        />
      ) : (
        <Attack by={m} t={t}>
          <p dir="auto">{translated || m.text}</p>
          {translated && translated !== m.text && !hideOriginals && <p className="card-original" lang={m.sourceLang} dir="auto">{m.text}</p>}
        </Attack>
      )}
      {deleting && <ConfirmDelete t={t} ask={t('delete_message_ask')} close={() => setDeleting(false)} confirm={() => session.send({ type: 'delete_message', messageId: m.id })} />}
      {m.status === 'translating' && <small>{t('translating')}</small>}
      {m.status === 'untranslated' && <small>{t('untranslated')}</small>}
      {(m.status === 'error' || m.status === 'delayed') && (
        <small className="problem">
          {t(m.status === 'error' ? 'translation_failed' : 'translation_delayed')}{' '}
          <button type="button" className="card-action" onClick={() => session.send({ type: 'retry_message', messageId: m.id })}>{t('retry')}</button>
        </small>
      )}
    </div>
  );
}

function Chat({ t, lang }: { t: T; lang: Lang }) {
  const { room, you } = useSession();
  const [draft, setDraft] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const messages = room?.messages ?? [];
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text && session.send({ type: 'chat', text })) setDraft('');
  };

  return (
    <>
      <div className="panel-scroll" aria-live="polite">
        {messages.length === 0 && <p className="muted">{t('chat_empty')}</p>}
        {messages.map((m) => <ChatMessage key={m.id} message={m} t={t} lang={lang} mine={m.authorId === you} />)}
        <div ref={end} />
      </div>
      <form className="panel-input" onSubmit={submit}>
        <input
          name="chat"
          value={draft}
          maxLength={1000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.nativeEvent.isComposing && e.preventDefault()}
          placeholder={t('chat_placeholder')}
          aria-label={t('chat_placeholder')}
        />
        <button className="icon-btn" aria-label={t('send')} title={t('send')}><SendIcon /></button>
      </form>
    </>
  );
}

/** The tree and the notes come from the same run, so both tabs can ask for a new one. */
function UpdateBar({ t }: { t: T }) {
  const { room } = useSession();
  const { status, error, data } = room!.summary;
  return (
    <>
      <div className="update-bar">
        <p className="muted">{t('notes_auto')}</p>
        <button type="button" className="btn small" disabled={status === 'working'} onClick={() => session.send({ type: 'summary' })}>
          {status === 'working' ? t('writing_notes') : data ? t('update_notes') : t('make_notes')}
        </button>
      </div>
      {status === 'error' && error && <p className="problem" role="alert">{t(`summary_${error}`)}</p>}
    </>
  );
}

function Notes({ t, lang }: { t: T; lang: Lang }) {
  const { room } = useSession();
  if (!room) return null;
  const { data } = room.summary;
  const numbers = new Map(room.cards.map((c, i) => [c.id, i + 1]));
  // The votes decide, not the AI: an idea moves up as soon as enough people are behind it.
  const people = room.participants.filter((p) => p.online).length;
  const isAgreed = (item: SummaryItem) => standing(item.sourceIds, room.cards, room.messages, room.links, people).agreed;
  const questions = new Set(room.cards.filter((c) => c.question).map((c) => c.id));
  const agreed = data?.proposals.filter(isAgreed) ?? [];
  const proposals = data?.proposals.filter((item) => !isAgreed(item) && !(item.sourceIds.length > 0 && item.sourceIds.every((id) => questions.has(id)))) ?? [];
  const settled = decidedLinks(room.polls, people);
  const open = data?.disagreements.filter(({ sourceIds }) => !sourceIds.some((a) => sourceIds.some((b) => settled.has(linkId(a, b))))) ?? [];
  const decided = room.polls.flatMap((poll) => {
    const winner = pollWinner(poll, people);
    return winner ? [{ poll, winner }] : [];
  });
  const said = (item: Wording) => <span dir="auto">{textIn(item, lang) || item.text}</span>;

  const sources = (item: SummaryItem) => (
    <span className="sources">
      {item.sourceIds.map((id) =>
        numbers.has(id) ? (
          <button type="button" key={id} onClick={() => window.dispatchEvent(new CustomEvent('starboard:focus', { detail: id }))}>
            {t('source_card', { n: numbers.get(id)! })}
          </button>
        ) : (
          <span key={id}>{t('source_chat')}</span>
        ),
      )}
    </span>
  );
  const text = (item: Texts) => <span dir="auto">{textIn(item, lang)}</span>;
  const section = (title: string, items: SummaryItem[]) => (
    <section>
      <h3>{title}</h3>
      {items.length === 0 && <p className="muted">{t('none_yet')}</p>}
      <ul>{items.map((item, i) => <li key={i}>{text(item)} {sources(item)}</li>)}</ul>
    </section>
  );
  const task = (item: SummaryTask, i: number) => (
    <li key={i}>
      {text(item)}
      <div className="muted">
        {t('owner')}: {item.owner ?? t('not_assigned')}. {t('deadline')}: {item.deadline ? textIn(item.deadline, lang) : t('no_deadline')}.
      </div>
      {sources(item)}
    </li>
  );

  return (
    <div className="panel-scroll">
      <UpdateBar t={t} />
      {data && (
        <div data-testid="notes">
          <p className="overview">{text(data.overview)}</p>
          <section>
            <h3>{t('agreed')}</h3>
            {agreed.length + decided.length === 0 && <p className="muted">{t('agreed_empty')}</p>}
            <ul data-testid="agreed">
              {decided.map(({ poll, winner }) => <li key={poll.id}>{said(poll.question)}{/[?？]$/.test((textIn(poll.question, lang) || poll.question.text).trim()) ? ' ' : ': '}<strong>{said(poll.options.find((o) => o.id === winner)!)}</strong></li>)}
              {agreed.map((item, i) => <li key={i}>{text(item)} {sources(item)}<VoteButtons ids={item.sourceIds} t={t} /></li>)}
            </ul>
          </section>
          <section>
            <h3>{t('proposals')}</h3>
            {proposals.length === 0 && <p className="muted">{t('none_yet')}</p>}
            <ul data-testid="proposals">{proposals.map((item, i) => <li key={i}>{text(item)} {sources(item)}<VoteButtons ids={item.sourceIds} t={t} /></li>)}</ul>
          </section>
          {section(t('open_points'), open)}
          <section>
            <h3>{t('tasks')}</h3>
            {data.tasks.length === 0 && <p className="muted">{t('none_yet')}</p>}
            <ul>{data.tasks.map(task)}</ul>
          </section>
        </div>
      )}
    </div>
  );
}

const TABS = ['chat', 'tree', 'notes', 'diagram'] as const;

export function SidePanel({ lang, tab, setTab, close }: { lang: Lang; tab: PanelTab; setTab: (tab: PanelTab) => void; close: () => void }) {
  const t = translator(lang);
  return (
    <aside className="panel">
      <div className="tabs" role="tablist">
        {TABS.map((name) => (
          <button type="button" role="tab" key={name} aria-selected={tab === name} onClick={() => setTab(name)}>{t(name)}</button>
        ))}
        <button type="button" className="icon-btn ml-auto" onClick={close} aria-label={t('close')}><CloseIcon /></button>
      </div>
      {tab === 'chat' && <Chat t={t} lang={lang} />}
      {tab === 'tree' && <div className="panel-scroll"><UpdateBar t={t} /><IdeaTree t={t} lang={lang} /></div>}
      {tab === 'notes' && <Notes t={t} lang={lang} />}
      {tab === 'diagram' && <DiagramTab t={t} lang={lang} />}
    </aside>
  );
}
