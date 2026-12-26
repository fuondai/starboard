import { useState, type FormEvent } from 'react';
import { normalizeRoomCode } from '../../../shared/roomCode';
import { BackIcon } from '../components/icons';
import { CountrySelect } from '../components/Flag';
import { LangSelect } from '../components/LangSelect';
import { LangToggle } from '../components/LangToggle';
import { MicCheck } from '../components/MicCheck';
import { VoicePlace } from '../components/VoicePlace';
import { ThemeToggle } from '../components/ThemeToggle';
import { WorldNet } from '../components/WorldNet';
import { translator } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { chooseLang, setPrefs, usePrefs } from '../prefs';

interface Props {
  mode: 'create' | 'join';
  roomId: string;
  back: () => void;
}

export function Entry({ mode, roomId, back }: Props) {
  const { lang, country } = usePrefs();
  const t = translator(lang);
  const { joinError, joining } = useSession();
  const [name, setName] = useState(() => localStorage.getItem('starboard.name') ?? '');
  const [code, setCode] = useState(roomId);
  const [terms, setTerms] = useState('');
  const [together, setTogether] = useState(true);
  const [badCode, setBadCode] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    localStorage.setItem('starboard.name', trimmed);
    if (mode === 'create') {
      const list = terms.split(/[,\n]/).map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 100);
      session.create(trimmed, lang, country, list, together ? 'same_room' : 'remote');
      return;
    }
    const normalized = normalizeRoomCode(code);
    setBadCode(!normalized);
    if (normalized) session.join(normalized, trimmed, lang, country);
  };

  const error = badCode ? t('err_room_not_found') : joinError ? t(`err_${joinError}`) : null;

  return (
    <main className="entry">
      <WorldNet />
      <form onSubmit={submit} noValidate={false}>
        <div className="flex items-center justify-between gap-3">
          <button type="button" className="back" onClick={back}><BackIcon size={20} /> {t('back')}</button>
          <div className="flex gap-2"><ThemeToggle /><LangToggle /></div>
        </div>
        <h1>{mode === 'create' ? t('create_meeting') : t('join_meeting')}</h1>
        {mode === 'join' && (
          <label className="field">
            <span>{t('meeting_id')}</span>
            <input
              name="meeting-id"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setBadCode(false);
                session.clearJoinError();
              }}
              placeholder="KTM-4827-QX"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              required
              className="code-input"
              aria-invalid={error !== null}
            />
          </label>
        )}
        {error && <p className="warn" role="alert">{error}</p>}
        <label className="field">
          <span>{t('your_name')}</span>
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoComplete="nickname" />
        </label>
        <div className="field-pair">
          <label className="field">
            <span>{t('your_language')}</span>
            <LangSelect label={t('your_language')} value={lang} change={chooseLang} />
          </label>
          <CountrySelect value={country} change={(value) => setPrefs({ country: value })} />
        </div>
        {mode === 'create' && (
          <VoicePlace t={t} together={together} change={setTogether} />
        )}
        <MicCheck t={t} />
        {mode === 'create' && (
          <details className="more">
            <summary>{t('terms')}</summary>
            <input name="terms" value={terms} aria-label={t('terms')} onChange={(e) => setTerms(e.target.value)} placeholder={t('terms_hint')} />
          </details>
        )}
        <button className="btn primary" type="submit" disabled={joining}>
          {joining ? t('connecting') : mode === 'create' ? t('create_and_enter') : t('join_now')}
        </button>
      </form>
    </main>
  );
}
