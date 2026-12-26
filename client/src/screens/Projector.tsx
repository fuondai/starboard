// Read-only bilingual view for the big screen.
import { useEffect } from 'react';
import { arrange } from '../../../shared/layout';
import { personStyle, Planet } from '../components/Planet';
import { QrCode } from '../components/QrCode';
import { Star } from '../components/Star';
import { AuthorFlag, Flag } from '../components/Flag';
import { Marks } from '../components/CardView';
import { Attached } from '../components/WebResult';
import { RELATION, translator } from '../i18n';
import { useSession } from '../net/useSession';
import { usePrefs } from '../prefs';

export function Projector() {
  const { lang } = usePrefs();
  const t = translator(lang);
  const { room, captions, joinError, ended, connection, provider } = useSession();
  const cards = room?.cards ?? [];
  // Keeps the newest card in view, wherever its topic stands.
  const newest = cards.at(-1);
  useEffect(() => {
    if (newest) document.getElementById(`screen-${newest.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [newest?.id, newest?.topicId]);

  if (joinError || ended) {
    return (
      <main className="projector">
        <p>{joinError ? t(`err_${joinError}`) : t(`ended_${ended!}`)}</p>
        <a className="link-btn" href="/">{t('go_home')}</a>
      </main>
    );
  }
  if (!room) return <main className="projector"><p>{t('connecting')}</p></main>;
  const numbers = new Map(cards.map((c, i) => [c.id, i + 1]));

  return (
    <main className="projector">
      <header>
        <span className="brand"><Star /> Starboard</span>
        <span className="code">{room.id}</span>
        {connection !== 'connected' && <span role="status">{t(connection === 'idle' ? 'connecting' : connection)}</span>}
        {provider === 'fake' && <span className="banner test">{t('fake_banner')}</span>}
        <ul className="people">
          {room.participants.filter((p) => p.online).map((p) => (
            <li key={p.id} style={personStyle(p.color)} className={p.speaking ? 'speaking' : ''}><Planet color={p.color} size={24} /> {p.name} <Flag country={p.country} size={24} /></li>
          ))}
        </ul>
        {cards.length > 0 && <QrCode roomId={room.id} size={92} />}
      </header>
      <ol>
        {cards.length === 0 && <li className="waiting"><QrCode roomId={room.id} size="min(46vh, 26rem)" />{t('projector_wait')}</li>}
        {arrange(cards, room.links, room.topics).flatMap((column) => [
          column.topic && <li key={column.topic.id} className="screen-topic"><h2>{column.topic.title.textVi}</h2><h2 lang="en">{column.topic.title.textEn}</h2></li>,
          ...column.cardIds.map((id) => cards.find((c) => c.id === id)!).map((card) => (
          <li key={card.id} style={personStyle(card.color)} id={`screen-${card.id}`} data-testid="screen-card">
            <div className="who">
              <span className="number">{numbers.get(card.id)}</span>
              <Planet color={card.color} size={28} /> <strong className="person">{card.authorName}</strong> <AuthorFlag by={card} size={26} />
              {(column.relations.get(card.id) ?? []).map((r) => (
                <span key={r.linkId} className={`tag ${r.type}`}>{t(RELATION[r.type], { n: numbers.get(r.targetId)! })}</span>
              ))}
              <Marks card={card} t={t} />
              {card.attachment && <div className="attached"><Attached item={card.attachment} /></div>}
            </div>
            <div className="both">
              <p lang="vi">{card.textVi || (card.sourceLang === 'vi' ? card.text : t('translating'))}</p>
              <p lang="en">{card.textEn || (card.sourceLang === 'en' ? card.text : t('translating'))}</p>
              {card.sourceLang !== 'vi' && card.sourceLang !== 'en' && <p className="card-original" lang={card.sourceLang} dir="auto">{card.text}</p>}
            </div>
          </li>
          )),
        ])}
      </ol>
      <div className="screen-captions">
        {Object.entries(captions).map(([id, caption]) => (
          <p key={id}><strong>{room.participants.find((p) => p.id === id)?.name}:</strong> {caption.text}</p>
        ))}
      </div>
    </main>
  );
}
