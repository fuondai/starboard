import { nativeName, type Lang } from '../../../shared/languages';
import { translator } from '../i18n';
import { useSession } from '../net/useSession';
import { Flag } from './Flag';
import { HandIcon, WaveIcon } from './icons';
import { personStyle, Planet } from './Planet';

export function Participants({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const { room, you, peers } = useSession();
  if (!room) return null;
  const queue = room.participants.filter((p) => p.handAt !== null).sort((a, b) => a.handAt! - b.handAt!);
  return (
    <ul className="people" aria-label={t('participants')}>
      {room.participants.map((p) => {
        const hand = queue.findIndex((q) => q.id === p.id) + 1;
        const voice = p.id !== you && p.online ? (peers[p.id] ?? 'connecting') : null;
        return (
          <li key={p.id} data-testid="person" data-voice={voice ?? ''} className={`${p.online ? '' : 'away'} ${p.speaking ? 'speaking' : ''}`} style={personStyle(p.color)}>
            <span className="avatar"><Planet color={p.color} size={30} /></span>
            <span className="name">{p.name}</span>
            <Flag country={p.country} />
            <span className="meta" title={nativeName(p.lang)}>{p.id === you ? t('you') : p.lang.toUpperCase()}</span>
            {p.speaking && <span className="state" title={t('speaking')}><WaveIcon size={18} /></span>}
            {!p.online && <span className="state">{t('away')}</span>}
            {hand > 0 && (
              <span className="hand" title={t('hand_order', { n: hand })} aria-label={t('hand_order', { n: hand })} data-testid="hand">
                <HandIcon size={14} /> {hand}
              </span>
            )}
            {voice && (
              <span className={`voice ${voice}`} title={t(voice === 'connected' ? 'voice_ok' : voice === 'failed' ? 'voice_bad' : 'voice_wait')} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
