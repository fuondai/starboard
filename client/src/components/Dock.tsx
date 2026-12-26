import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Lang } from '../../../shared/types';
import { translator } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { CopyIcon, ExitIcon, GearIcon, HandIcon, InviteIcon, MicIcon, ChatIcon, CloseIcon, PollIcon, QrIcon, SendIcon, SummaryIcon } from './icons';
import { PollForm, PollSuggestion } from './Votes';
import { personStyle } from './Planet';
import { QrOverlay } from './QrCode';
import { copy, InvitePopover, SettingsPopover } from './Popovers';

export type PanelTab = 'chat' | 'tree' | 'notes' | 'diagram';

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Live captions and the box for typing an idea, floating over the board. */
export function Composer({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const { room, connection, captions } = useSession();
  const [draft, setDraft] = useState('');
  const [polling, setPolling] = useState(false);
  const closePoll = useCallback(() => setPolling(false), []);
  useEffect(() => {
    const toggle = () => setPolling((open) => !open);
    window.addEventListener('starboard:poll', toggle);
    return () => window.removeEventListener('starboard:poll', toggle);
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text && session.send({ type: 'text_card', text })) setDraft('');
  };
  return (
    <div className="composer">
      <div className="captions" aria-live="polite">
        {Object.entries(captions).map(([id, caption]) => (
          <p key={id} data-testid="caption">
            <strong>{room?.participants.find((p) => p.id === id)?.name}:</strong> <span>{caption.text}</span>
          </p>
        ))}
      </div>
      {polling ? <PollForm t={t} close={closePoll} /> : <PollSuggestion t={t} lang={lang} />}
      <form onSubmit={submit} className="idea-form">
        <input
          name="idea"
          value={draft}
          maxLength={1000}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.nativeEvent.isComposing && e.preventDefault()}
          placeholder={t('idea_placeholder')}
          aria-label={t('idea_placeholder')}
        />
        <button className="icon-btn" aria-label={t('add_idea')} title={t('add_idea')} disabled={connection !== 'connected'}><SendIcon /></button>
      </form>
    </div>
  );
}

function Control({ icon, label, onClick, className = '', ...rest }: { icon: ReactNode; label: string; onClick: () => void; className?: string } & Record<string, unknown>) {
  return (
    <button type="button" className={`control ${className}`} onClick={onClick} {...rest}>
      <i>{icon}</i>
      <span>{label}</span>
    </button>
  );
}

interface DockProps { lang: Lang; panel: PanelTab | null; openPanel: (tab: PanelTab | null) => void; onLeave: () => void }

export function Dock({ lang, panel, openPanel, onLeave }: DockProps) {
  const t = translator(lang);
  const { room, you, talk, connection, speech } = useSession();
  const [popover, setPopover] = useState<'invite' | 'settings' | 'qr' | null>(null);
  const closePopover = useCallback(() => setPopover(null), []);
  const me = room?.participants.find((p) => p.id === you);
  const speaker = room?.participants.find((p) => p.speaking && p.id !== you);
  const micState = session.mic.state;
  const online = connection === 'connected';
  const blocked = session.floorTaken();

  useEffect(() => {
    // Space works as the talk button unless the user is typing.
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target)) return;
      e.preventDefault();
      if (!e.repeat) session.press();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target)) return;
      e.preventDefault();
      session.release();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const press = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    session.press();
  };

  // Letting go away from the button throws the words away.
  const [away, setAway] = useState(false);
  const outside = (e: PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientX < box.left - 24 || e.clientX > box.right + 24 || e.clientY < box.top - 24 || e.clientY > box.bottom + 24;
  };
  useEffect(() => {
    if (talk === 'idle') return setAway(false);
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') session.discardTalking();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [talk]);

  const label = talk === 'held' ? t(away ? 'release_to_cancel' : 'talking')
    : talk === 'locked' ? t('locked')
    : micState !== 'on' ? (micState === 'starting' ? t('mic_starting') : t('enable_mic_to_talk'))
    : blocked && speaker ? t('someone_talking', { name: speaker.name })
    : t('hold_to_talk');

  const warning = micState === 'denied' || micState === 'error' || micState === 'insecure' ? t(`mic_${micState}`)
    : speech === 'bad_key' || speech === 'error' ? t(`speech_${speech}`)
    : null;

  const messages = room?.messages.length ?? 0;
  const seen = useRef(messages);
  if (panel === 'chat') seen.current = messages;
  const unread = Math.max(0, messages - seen.current);
  const toggle = (tab: PanelTab) => openPanel(panel === tab ? null : tab);
  if (!room) return null;

  return (
    <footer className="dock">
      <div className="dock-side">
        <button type="button" className="code" onClick={() => void copy(room.id)} title={t('copy_id')} aria-label={`${t('copy_id')} ${room.id}`}>
          <span data-testid="room-id">{room.id}</span> <CopyIcon size={17} />
        </button>
        <button type="button" className="icon-btn" data-testid="qr" aria-label={t('show_qr')} title={t('show_qr')} onClick={() => setPopover(popover === 'qr' ? null : 'qr')}><QrIcon /></button>
      </div>
      <div className="dock-center">
        <Control icon={<InviteIcon />} label={t('invite_short')} aria-expanded={popover === 'invite'} onClick={() => setPopover(popover === 'invite' ? null : 'invite')} />
        <Control icon={<HandIcon />} label={me?.handAt != null ? t('lower_hand') : t('have_point')} data-testid="point" aria-pressed={me?.handAt != null} disabled={!online} onClick={() => session.send({ type: 'hand', raised: me?.handAt == null })} />
        <button
          type="button"
          className={`talk ${talk}${away ? ' away' : ''}`}
          style={me && personStyle(me.color)}
          data-testid="talk"
          title={t('hold_hint')}
          disabled={!online || (blocked && talk === 'idle')}
          onPointerDown={press}
          onPointerMove={(e) => talk === 'held' && setAway(outside(e))}
          onPointerUp={(e) => (talk === 'held' && outside(e) ? session.discardTalking() : session.release())}
          onPointerCancel={() => session.stopTalking()}
          onContextMenu={(e) => e.preventDefault()}
          aria-pressed={talk !== 'idle'}
        >
          <MicIcon size={26} />
          <span>{label}</span>
        </button>
        <Control icon={<GearIcon />} label={t('settings')} aria-expanded={popover === 'settings'} onClick={() => setPopover(popover === 'settings' ? null : 'settings')} />
        <Control icon={<ExitIcon />} label={t('leave')} className="leave" onClick={onLeave} />
        {popover === 'invite' && <InvitePopover t={t} roomId={room.id} close={closePopover} enlarge={() => setPopover('qr')} />}
        {popover === 'qr' && createPortal(<QrOverlay t={t} roomId={room.id} close={closePopover} />, document.body)}
        {popover === 'settings' && <SettingsPopover t={t} roomId={room.id} close={closePopover} />}
        {talk !== 'idle' && !away && (
          <div className="talk-cancel">
            {talk === 'locked' ? <button type="button" className="btn small" onClick={() => session.discardTalking()}><CloseIcon size={18} /> {t('cancel_talk')}</button> : <span>{t('cancel_hint')}</span>}
          </div>
        )}
        {warning && !popover && talk === 'idle' && <p className="dock-warning" role="status">{warning}</p>}
      </div>
      <div className="dock-side end">
        <Control icon={<>{<ChatIcon />}{unread > 0 && <b className="unread" data-testid="unread">{unread}</b>}</>} label={t('chat')} aria-pressed={panel === 'chat'} onClick={() => toggle('chat')} />
        <Control icon={<SummaryIcon />} label={t('notes')} aria-pressed={panel === 'notes'} onClick={() => toggle('notes')} />
        <Control icon={<PollIcon />} label={t('poll')} title={t('new_poll')} onClick={() => window.dispatchEvent(new Event('starboard:poll'))} />
      </div>
    </footer>
  );
}
