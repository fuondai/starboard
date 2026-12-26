// Agreeing with ideas and choosing between options, on the board and in the notes.
import { useEffect, useState, type FormEvent } from 'react';
import { textIn } from '../../../shared/languages';
import { settledLinks } from '../../../shared/layout';
import { CARD_WIDTH, type Lang, type Poll, type Wording } from '../../../shared/types';
import { pollWinner, standing } from '../../../shared/votes';
import type { T } from '../i18n';
import { translator } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { AuthorFlag } from './Flag';
import { CheckIcon, CloseIcon, NoIcon, PlusIcon, PollIcon, YesIcon } from './icons';
import { personStyle, Planet } from './Planet';

const said = (item: Wording, lang: Lang) => textIn(item, lang) || item.text;

/** Agree or disagree with an idea. The numbers count what people said as well as what they clicked. */
export function VoteButtons({ ids, t }: { ids: string[]; t: T }) {
  const { room, you } = useSession();
  if (!room || ids.length === 0) return null;
  const { yes, no, agreed } = standing(ids, room.cards, room.messages, room.links, room.participants.filter((p) => p.online).length);
  const names = (side: Set<string>) => room.participants.filter((p) => side.has(p.id)).map((p) => p.name).join(', ');
  const vote = (choice: 'yes' | 'no', chosen: boolean) => {
    // The vote goes to the first entry; older votes on the others would speak against it.
    for (const [i, id] of ids.entries()) {
      const mine = [...room.cards, ...room.messages].find((e) => e.id === id)?.votes[you!];
      if (i === 0) session.send({ type: 'vote', id, choice: chosen && mine === choice ? null : choice });
      else if (mine) session.send({ type: 'vote', id, choice: null });
    }
  };
  const button = (choice: 'yes' | 'no', side: Set<string>, label: string) => {
    const chosen = you !== null && side.has(you);
    return (
      <button type="button" className={`vote ${choice}`} aria-pressed={chosen} aria-label={`${label}: ${side.size}`} title={[label, names(side)].filter(Boolean).join(': ')} onClick={() => vote(choice, chosen)}>
        {choice === 'yes' ? <YesIcon size={16} /> : <NoIcon size={16} />} {side.size}
      </button>
    );
  };
  return (
    <div className="votes nodrag" data-testid="votes">
      {button('yes', yes, t('vote_yes'))}
      {button('no', no, t('vote_no'))}
      {agreed && <span className="team-agrees"><CheckIcon size={16} /> {t('team_agrees')}</span>}
    </div>
  );
}

/** A poll as it stands on the board. */
export function PollView({ poll, lang }: { poll: Poll; lang: Lang }) {
  const t = translator(lang);
  const { room, you } = useSession();
  if (!room) return null;
  const online = room.participants.filter((p) => p.online);
  const winner = pollWinner(poll, online.length);
  const cast = Object.keys(poll.votes).length;
  const all = Math.max(online.length, cast);
  return (
    <article className="poll" data-testid="poll" style={{ width: CARD_WIDTH }}>
      <header><PollIcon size={20} /> <strong>{t('poll')}</strong> <span>{poll.authorName}</span> <AuthorFlag by={poll} size={18} /></header>
      <h3 dir="auto">{said(poll.question, lang)}</h3>
      <div className="poll-options nodrag">
        {poll.options.map((option) => {
          const voters = room.participants.filter((p) => poll.votes[p.id] === option.id);
          const count = Object.values(poll.votes).filter((v) => v === option.id).length;
          const mine = you !== null && poll.votes[you] === option.id;
          return (
            <button type="button" key={option.id} className={winner === option.id ? 'won' : ''} aria-pressed={mine} disabled={poll.closed}
              style={{ '--share': `${all ? (count / all) * 100 : 0}%` } as React.CSSProperties}
              onClick={() => session.send({ type: 'vote_poll', pollId: poll.id, optionId: mine ? null : option.id })}>
              <span dir="auto">{said(option, lang)}</span>
              <span className="poll-voters">{voters.map((p) => <span key={p.id} title={p.name} style={personStyle(p.color)}><Planet color={p.color} size={18} /></span>)}</span>
              <strong>{count}</strong>
              {winner === option.id && <em><CheckIcon size={15} /> {t('poll_chosen')}</em>}
            </button>
          );
        })}
      </div>
      <footer>
        <span>{t('poll_voted', { n: cast, all })}</span>
        {poll.closed ? <span>{t('poll_closed')}</span> : <button type="button" className="card-action nodrag" onClick={() => session.send({ type: 'close_poll', pollId: poll.id })}>{t('poll_close')}</button>}
      </footer>
    </article>
  );
}

export function PollForm({ t, close }: { t: T; close: () => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim() && filled.length >= 2 && session.send({ type: 'create_poll', question: question.trim(), options: filled })) close();
  };
  return (
    <form className="poll-form" onSubmit={submit} aria-label={t('new_poll')}>
      <header><h2>{t('new_poll')}</h2><button type="button" className="icon-btn" aria-label={t('close')} title={t('close')} onClick={close}><CloseIcon /></button></header>
      <input name="poll-question" autoFocus value={question} maxLength={200} placeholder={t('poll_question')} aria-label={t('poll_question')} onChange={(e) => setQuestion(e.target.value)} />
      {options.map((option, i) => (
        <input key={i} name={`poll-option-${i + 1}`} value={option} maxLength={100} placeholder={t('poll_option', { n: i + 1 })} aria-label={t('poll_option', { n: i + 1 })}
          onChange={(e) => setOptions(options.map((o, k) => (k === i ? e.target.value : o)))} />
      ))}
      <footer>
        {options.length < 6 && <button type="button" className="btn small" onClick={() => setOptions([...options, ''])}><PlusIcon size={18} /> {t('poll_more')}</button>}
        <button className="btn small primary" disabled={!question.trim() || filled.length < 2}>{t('new_poll')}</button>
      </footer>
    </form>
  );
}

/** Offers a poll when two ideas clash, or when somebody asks something that everyone has to choose. */
export function PollSuggestion({ t, lang }: { t: T; lang: Lang }) {
  const { room } = useSession();
  const [dismissed, setDismissed] = useState<string[]>([]);
  if (!room) return null;
  const cards = new Map(room.cards.map((c) => [c.id, c]));
  const settled = settledLinks(room.cards, room.links);
  const clashes = room.links.flatMap((l) => {
    const [a, b] = [cards.get(l.a), cards.get(l.b)];
    return l.type === 'conflict' && !l.removed && !settled.has(l.id) && a && b
      ? [{ source: l.id, at: Math.max(a.createdAt, b.createdAt), text: t('suggest_conflict'), options: [a, b].map((c) => textIn(c.title, lang) || c.text) }] : [];
  });
  const questions = room.cards.filter((c) => c.question && c.choices.length >= 2)
    .map((c) => ({ source: c.id, at: c.createdAt, text: t('suggest_question'), options: c.choices.map((o) => textIn(o, lang)) }));
  const offer = [...clashes, ...questions]
    .filter(({ source }) => !dismissed.includes(source) && !room.polls.some((p) => p.source === source))
    .sort((a, b) => b.at - a.at)[0];
  if (!offer) return null;
  return (
    <div className="poll-offer" role="status" data-testid="poll-offer">
      <PollIcon />
      <div>
        <strong>{offer.text}</strong>
        <ul>{offer.options.map((option, i) => <li key={i} dir="auto">{option}</li>)}</ul>
      </div>
      <div className="poll-offer-actions">
        <button type="button" className="btn small primary" onClick={() => session.send({ type: 'start_poll', source: offer.source })}>{t('new_poll')}</button>
        <button type="button" className="btn small" onClick={() => setDismissed([...dismissed, offer.source])}>{t('not_now')}</button>
      </div>
    </div>
  );
}
