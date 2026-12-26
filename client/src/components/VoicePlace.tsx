import type { T } from '../i18n';

/** Decides whether the app plays voices: needed when people are apart, an echo when they sit together. */
export function VoicePlace({ t, together, change }: { t: T; together: boolean; change: (together: boolean) => void }) {
  return (
    <fieldset className="field">
      <legend>{t('voice_place')}</legend>
      <div className="segmented wide">
        <button type="button" aria-pressed={together} onClick={() => change(true)}>{t('same_room')}</button>
        <button type="button" aria-pressed={!together} onClick={() => change(false)}>{t('remote')}</button>
      </div>
      <p className="muted">{t(together ? 'same_room_hint' : 'remote_hint')}</p>
    </fieldset>
  );
}
