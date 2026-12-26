import { useCallback, useRef, useState, type FormEvent } from 'react';
import { calendarLink, dateLabel, isUrgent } from '../../../shared/calendar';
import { boardMarkdown, type SoloCard } from '../../../shared/solo';
import { uiLang, type UiLang } from '../../../shared/languages';
import { BackIcon, CalendarIcon, CopyIcon, ImportantIcon, MicIcon, PrintIcon, UrgentIcon } from '../components/icons';
import { LangToggle } from '../components/LangToggle';
import { Star } from '../components/Star';
import { ThemeToggle } from '../components/ThemeToggle';
import { WorldNet } from '../components/WorldNet';
import { translator } from '../i18n';
import { usePrefs } from '../prefs';
import { Sheet } from './Sheet';
import { soloTranslator, type SoloT } from './strings';
import { useSolo } from './useSolo';
import './solo.css';

function Card({ card, lang, t }: { card: SoloCard; lang: UiLang; t: SoloT }) {
  const urgent = isUrgent(card);
  const calendar = card.start && calendarLink({ title: card.action[lang] || card[lang], start: card.start, place: card.where, details: `${card.en}\n${card.vi}` });
  const facts = [[t('do'), card.action[lang]], [t('when'), card.when[lang]], [t('where'), card.where]].filter(([, value]) => value);
  return (
    <article className={`solo-card ${card.important ? 'important' : ''}`} data-testid="solo-card">
      <header>
        {urgent && <span className="mark urgent"><UrgentIcon size={15} /> {t('urgent')}</span>}
        {card.important && <span className="mark important"><ImportantIcon size={15} /> {t('important')}</span>}
        {!urgent && !card.important && <span className="solo-calm">{t('not_urgent')}</span>}
        {card.times > 1 && <span className="solo-mark">{t('said_times', { n: card.times })}</span>}
        {card.changed && <span className="solo-mark changed">{t('date_changed')}</span>}
        <time>{card.time}</time>
      </header>
      <p className="solo-point">{card[lang]}</p>
      {facts.length > 0 && <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      {calendar && <a className="btn small" href={calendar} target="_blank" rel="noreferrer"><CalendarIcon size={18} /> {t('calendar', { date: dateLabel(card.start, lang) })}</a>}
      <p className="solo-heard">{t('heard', { text: card.original })}</p>
    </article>
  );
}

export function SoloScreen({ onLeave }: { onLeave: () => void }) {
  const lang = uiLang(usePrefs().lang);
  const t = soloTranslator(lang);
  const meter = useRef<HTMLDivElement>(null);
  const onLevel = useCallback((level: number, talking: boolean) => {
    if (!meter.current) return;
    meter.current.style.transform = `scaleX(${level})`;
    meter.current.dataset.speech = String(talking);
  }, []);
  const solo = useSolo(onLevel);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const { cards, talk, board, mic } = solo;
  const fresh = board ? talk.length - board.used : 0;
  const nothing = cards.length === 0 && talk.length === 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = note.trim();
    if (!text) return;
    solo.addNote(text);
    setNote('');
  };
  const copy = () =>
    navigator.clipboard.writeText(boardMarkdown(board!, lang)).then(() => solo.say({ key: 'copied' }), () => solo.say({ key: 'copy_failed' }));

  return (
    <main className="solo">
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label={translator(lang)('back')} title={translator(lang)('back')} onClick={onLeave}><BackIcon /></button>
        <span className="brand"><Star /> Starboard <small>Solo</small></span>
        <div className="topbar-group end"><LangToggle /><ThemeToggle /></div>
      </header>

      <div className="solo-stage">
        {nothing && !board && <WorldNet />}
        <section className="solo-cards" aria-label={t('cards')}>
          <div className="solo-head">
            <h1>{t('cards')}</h1>
            {(!nothing || board) && !asking && <button type="button" className="btn small" onClick={() => setAsking(true)}>{t('clear')}</button>}
          </div>
          {asking && (
            <div className="solo-ask" role="alertdialog" aria-label={t('clear_ask')}>
              <p>{t('clear_ask')}</p>
              <button type="button" className="btn small danger" onClick={() => { solo.clear(); setAsking(false); }}>{t('clear_yes')}</button>
              <button type="button" className="btn small" autoFocus onClick={() => setAsking(false)}>{t('cancel')}</button>
            </div>
          )}
          <form onSubmit={submit}>
            <input name="note" value={note} maxLength={500} autoComplete="off" placeholder={t('note_placeholder')} aria-label={t('note_placeholder')} onChange={(e) => setNote(e.target.value)} />
            <button className="btn small">{t('add_note')}</button>
          </form>
          <div className="solo-scroll">
            {cards.length === 0 && (
              <div className="solo-empty">
                <h2>{t('cards_empty_title')}</h2>
                <p>{t('cards_empty')}</p>
              </div>
            )}
            {cards.map((card) => <Card key={card.id} card={card} lang={lang} t={t} />)}
            {talk.length > 0 && (
              <details className="solo-talk">
                <summary>{t('all_talk')}</summary>
                {talk.map((entry, i) => (
                  <p key={i}><b>{entry.time}{entry.mine && `, ${t('my_note')}`}</b> {entry.text}</p>
                ))}
              </details>
            )}
          </div>
        </section>

        <section className="solo-board" aria-label={t('board')}>
          <div className="solo-head">
            <h1>{t('board')}</h1>
            <div>
              {board && <button type="button" className="btn small" onClick={() => void copy()}><CopyIcon size={17} /> {t('copy')}</button>}
              {board && <button type="button" className="btn small" onClick={() => window.print()}><PrintIcon size={18} /> {t('print')}</button>}
              <button type="button" className="btn small primary" disabled={solo.drawing || nothing} onClick={() => void solo.makeBoard()}>
                {solo.drawing ? t('board_drawing') : !board ? t('board_make') : fresh > 0 ? t('board_update_new', { n: fresh }) : t('board_update')}
              </button>
            </div>
          </div>
          <div className="solo-scroll">
            {board ? <Sheet board={board} lang={lang} /> : (
              <div className="solo-empty">
                <h2>{t('board_empty_title')}</h2>
                <p>{t('board_empty')}</p>
              </div>
            )}
          </div>
        </section>
      </div>

      <footer className="solo-dock">
        <p role="status" data-testid="solo-status">{t(solo.status.key, solo.status.values)}</p>
        <div className="solo-controls">
          <button type="button" className={`talk ${mic === 'on' ? 'held' : ''}`} data-testid="listen" aria-pressed={mic === 'on'} disabled={mic === 'starting'} onClick={solo.toggleMic}>
            <MicIcon size={26} />
            <span>{t(mic === 'on' ? 'stop' : 'listen')}</span>
          </button>
          <button type="button" className="btn" disabled={!solo.canAsk} onClick={() => void solo.makeCards()}>{t('missed')}</button>
        </div>
        <div className="solo-side">
          {mic === 'on' && (
            <div className="solo-level">
              <div className="meter" aria-hidden="true"><div ref={meter} /></div>
              <span>{t(solo.talking ? 'speech' : 'no_speech')}</span>
            </div>
          )}
          <label className="check"><input type="checkbox" checked={solo.auto} onChange={(e) => solo.changeAuto(e.target.checked)} /> {t('auto')}</label>
        </div>
      </footer>
    </main>
  );
}
