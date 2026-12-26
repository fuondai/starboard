import { useState } from 'react';
import { calendarLink, dateLabel } from '../../../shared/calendar';
import { textIn } from '../../../shared/languages';
import { CARD_WIDTH, type Card, type Lang } from '../../../shared/types';
import { translator, type T } from '../i18n';
import { session } from '../net/session';
import { ConfirmDelete } from './ConfirmDelete';
import { AuthorFlag } from './Flag';
import { CalendarIcon, CloseIcon, DeleteIcon, EditIcon, ImportantIcon, LinkIcon, UrgentIcon } from './icons';
import { CardSky, personStyle, Planet } from './Planet';
import { Attack } from './Attack';
import { VoteButtons } from './Votes';
import { Attached } from './WebResult';

export const clock = (at: number, lang: Lang) =>
  new Date(at).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

/** Longer remarks get a short heading; a short remark is its own heading. */
const LONG = 110;

/** The room shows the panel, because the board zooms and a card is too small for it. */
export const openWebPanel = (id: string) => window.dispatchEvent(new CustomEvent('starboard:web', { detail: id }));

const MARKS = [['important', ImportantIcon], ['urgent', UrgentIcon]] as const;

export function Marks({ card, t }: { card: Card; t: T }) {
  const marks = MARKS.filter(([name]) => card[name]);
  return marks.length > 0 && (
    <div className="marks">{marks.map(([name, Icon]) => <span key={name} className={`mark ${name}`}><Icon size={14} /> {t(name)}</span>)}</div>
  );
}

interface Props {
  card: Card;
  number: number;
  lang: Lang;
  hideOriginal: boolean;
  mine: boolean;
  /** What this card says about earlier cards that do not stand right above it. */
  children?: React.ReactNode;
}

export function CardView({ card, number, lang, hideOriginal, mine, children }: Props) {
  const t = translator(lang);
  const [draft, setDraft] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const translated = textIn(card, lang);
  const title = textIn(card.title, lang);
  const long = (translated || card.text).length > LONG;
  const showOriginal = translated !== '' && translated !== card.text && !hideOriginal;

  const save = () => {
    const text = draft?.trim();
    if (text) session.send({ type: 'edit_card', cardId: card.id, text });
    setDraft(null);
  };

  return (
    <article className="card" data-testid="card" style={{ ...personStyle(card.color), width: CARD_WIDTH }}>
      <CardSky id={card.id} color={card.color} />
      <header>
        <Planet color={card.color} size={24} />
        <strong className="person">{card.authorName}</strong>
        <AuthorFlag by={card} />
        {draft === null && (
          <span className="card-actions nodrag">
            {MARKS.map(([name, Icon]) => (
              <button key={name} type="button" className={`card-tool ${name}`} aria-pressed={card[name]} aria-label={t(name)} title={t(name)}
                onClick={() => session.send({ type: 'set_marks', cardId: card.id, important: card.important, urgent: card.urgent, [name]: !card[name] })}><Icon size={17} /></button>
            ))}
            {mine && !card.attachment && card.status !== 'translating' && <button type="button" className="card-tool" aria-label={t('add_web')} title={t('add_web')} onClick={() => openWebPanel(card.id)}><LinkIcon size={17} /></button>}
            {mine && <button type="button" className="card-tool" aria-label={t('edit')} title={t('edit')} onClick={() => setDraft(session.written(card.id))}><EditIcon size={17} /></button>}
            {mine && <button type="button" className="card-tool" aria-label={t('delete')} title={t('delete')} onClick={() => setDeleting(true)}><DeleteIcon size={17} /></button>}
          </span>
        )}
        <span className="card-number" title={clock(card.createdAt, lang)}>{number}</span>
      </header>
      {children}
      <Marks card={card} t={t} />
      {draft !== null ? (
        <div className="nodrag nopan">
          <textarea
            value={draft}
            autoFocus
            rows={4}
            maxLength={1000}
            aria-label={t('edit')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          <div className="flex gap-2">
            <button type="button" className="btn small primary" onClick={save}>{t('save')}</button>
            <button type="button" className="btn small" onClick={() => setDraft(null)}>{t('cancel')}</button>
          </div>
        </div>
      ) : (
        <Attack by={card} t={t}>
        <div className="card-body nowheel">
          {long && title && <h3>{title}</h3>}
          <p className={long ? 'card-text' : 'card-text main'} dir="auto">{translated || card.text}</p>
          {showOriginal && <p className="card-original" lang={card.sourceLang} dir="auto">{card.text}</p>}
        </div>
        </Attack>
      )}
      {card.start && (
        <a className="calendar nodrag" target="_blank" rel="noreferrer" href={calendarLink({
          title: title || translated || card.text, start: card.start, details: `${card.textEn}\n${card.textVi}`.trim(),
          place: card.attachment?.kind === 'link' && card.attachment.source === 'Google Maps' ? card.attachment.title : '',
        })}><CalendarIcon size={16} /> {t('add_calendar', { when: dateLabel(card.start, lang) })}</a>
      )}
      {card.attachment && (
        <div className="attached">
          <Attached item={card.attachment} />
          {mine && <button type="button" className="attached-remove nodrag" aria-label={t('detach')} title={t('detach')} onClick={() => session.send({ type: 'detach', cardId: card.id })}><CloseIcon size={16} /></button>}
        </div>
      )}
      {!card.question && draft === null && <VoteButtons ids={[card.id]} t={t} />}
      {deleting && <ConfirmDelete t={t} ask={t('delete_card_ask')} close={() => setDeleting(false)} confirm={() => session.send({ type: 'delete_card', cardId: card.id })} />}
      {card.status === 'translating' && <footer role="status">{t('translating')}</footer>}
      {card.status === 'untranslated' && <footer>{t('untranslated')}</footer>}
      {(card.status === 'error' || card.status === 'delayed') && (
        <footer className="problem">
          {t(card.status === 'error' ? 'translation_failed' : 'translation_delayed')}
          <button type="button" className="card-action nodrag" onClick={() => session.send({ type: 'retry_card', cardId: card.id })}>{t('retry')}</button>
        </footer>
      )}
    </article>
  );
}
