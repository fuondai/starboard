import { useEffect, useRef, useState } from 'react';
import type { T } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { MicIcon } from './icons';

export function DeviceSelect({ t }: { t: T }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const load = () => void navigator.mediaDevices.enumerateDevices().then((all) => setDevices(all.filter((d) => d.kind === 'audioinput')));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);
  return (
    <label className="field">
      <span>{t('mic_device')}</span>
      <select value={session.mic.deviceId} onChange={(e) => void session.mic.enable(e.target.value)}>
        {devices.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || `Micro ${i + 1}`}</option>
        ))}
      </select>
    </label>
  );
}

function Meter({ label }: { label: string }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = (level: number) => {
      if (bar.current) bar.current.style.transform = `scaleX(${level.toFixed(3)})`;
    };
    session.mic.levelListeners.add(show);
    return () => void session.mic.levelListeners.delete(show);
  }, []);
  return (
    <div className="meter" role="img" aria-label={label}>
      <div ref={bar} />
    </div>
  );
}

export function MicCheck({ t }: { t: T }) {
  useSession();
  const state = session.mic.state;
  return (
    <fieldset className="mic-check">
      <legend>{t('mic_title')}</legend>
      {state === 'on' ? (
        <>
          <DeviceSelect t={t} />
          <Meter label={t('mic_level')} />
        </>
      ) : (
        <button type="button" className="btn" onClick={() => void session.mic.enable()} disabled={state === 'starting'}>
          <MicIcon /> {state === 'starting' ? t('mic_starting') : t('mic_enable')}
        </button>
      )}
      {(state === 'denied' || state === 'error' || state === 'insecure') && <p className="warn">{t(`mic_${state}`)}</p>}
    </fieldset>
  );
}
