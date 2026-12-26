import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { T } from '../i18n';
import { copy } from './Popovers';
import { CloseIcon, CopyIcon } from './icons';

export const inviteLink = (roomId: string): string => `${location.origin}/r/${roomId}`;

/** The invite link as a picture to scan. Drawn as lines, so it is sharp at any size. */
export function QrCode({ roomId, size }: { roomId: string; size: number | string }) {
  const link = inviteLink(roomId);
  const [svg, setSvg] = useState('');
  useEffect(() => {
    void QRCode.toString(link, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(setSvg);
  }, [link]);
  return <div className="qr" role="img" aria-label={link} style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Fills the window, so that people around the table can scan it from their seats. */
export function QrOverlay({ t, roomId, close }: { t: T; roomId: string; close: () => void }) {
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [close]);
  return (
    <div className="overlay qr-overlay" role="dialog" aria-label={t('show_qr')} onClick={(e) => e.target === e.currentTarget && close()}>
      <div>
        <button type="button" className="icon-btn" aria-label={t('close')} title={t('close')} onClick={close}><CloseIcon /></button>
        <h2>{t('scan_to_join')}</h2>
        <QrCode roomId={roomId} size="min(56vh, 30rem)" />
        <strong className="qr-id">{roomId}</strong>
        <button type="button" className="btn" onClick={() => void copy(inviteLink(roomId))}><CopyIcon size={18} /> {t('copy_link')}</button>
      </div>
    </div>
  );
}
