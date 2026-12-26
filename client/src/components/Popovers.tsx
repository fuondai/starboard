import { useEffect } from 'react';
import type { T } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { setPrefs, usePrefs } from '../prefs';
import { CloseIcon, CopyIcon, ProjectorIcon } from './icons';
import { CountrySelect } from './Flag';
import { inviteLink, QrCode } from './QrCode';
import { DeviceSelect } from './MicCheck';
import { VoicePlace } from './VoicePlace';

export async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  session.notify('copied');
}

function Popover({ title, t, close, children }: { title: string; t: T; close: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  return (
    <div className="popover" role="dialog" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon-btn" aria-label={t('close')} title={t('close')} onClick={close}><CloseIcon /></button>
      </header>
      {children}
    </div>
  );
}

export function InvitePopover({ t, roomId, close, enlarge }: { t: T; roomId: string; close: () => void; enlarge: () => void }) {
  const link = inviteLink(roomId);
  return (
    <Popover title={t('invite')} t={t} close={close}>
      <p className="muted">{t('invite_hint')}</p>
      <div className="copy-row"><strong>{roomId}</strong><button type="button" className="btn small" onClick={() => void copy(roomId)}><CopyIcon size={18} /> {t('copy_id')}</button></div>
      <div className="copy-row"><span>{link}</span><button type="button" className="btn small primary" onClick={() => void copy(link)}><CopyIcon size={18} /> {t('copy_link')}</button></div>
      <button type="button" className="qr-button" title={t('show_qr')} aria-label={t('show_qr')} onClick={enlarge}><QrCode roomId={roomId} size={190} /></button>
    </Popover>
  );
}

export function SettingsPopover({ t, roomId, close }: { t: T; roomId: string; close: () => void }) {
  const { room, you } = useSession();
  const { hideOriginals, filter } = usePrefs();
  return (
    <Popover title={t('settings')} t={t} close={close}>
      {session.mic.state === 'on' ? (
        <DeviceSelect t={t} />
      ) : (
        <button type="button" className="btn" onClick={() => void session.mic.enable()}>{t('mic_enable')}</button>
      )}
      <CountrySelect value={room?.participants.find((p) => p.id === you)?.country ?? ''} change={(country) => {
        setPrefs({ country });
        session.send({ type: 'set_country', country });
      }} />
      <VoicePlace t={t} together={room?.voiceMode === 'same_room'} change={(together) => session.setVoiceMode(together ? 'same_room' : 'remote')} />
      <label className="check">
        <input type="checkbox" checked={hideOriginals} onChange={(e) => setPrefs({ hideOriginals: e.target.checked })} />
        {t('hide_originals')}
      </label>
      <label className="check">
        <input type="checkbox" checked={filter} onChange={(e) => setPrefs({ filter: e.target.checked })} />
        {t('filter_words')}
      </label>
      <a className="btn" href={`/r/${roomId}/screen`} target="_blank" rel="noreferrer"><ProjectorIcon /> {t('projector')}</a>
    </Popover>
  );
}
