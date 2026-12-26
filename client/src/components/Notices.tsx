import type { Lang } from '../../../shared/types';
import { translator } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';

export function Banners({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const { provider, storageOk, soundBlocked } = useSession();
  return (
    <div className="banners">
      {provider === 'fake' && <p className="banner test" data-testid="fake-banner">{t('fake_banner')}</p>}
      {provider === 'none' && <p className="banner" data-testid="key-banner">{t('no_key_banner')}</p>}
      {!storageOk && <p className="banner" data-testid="storage-banner">{t('storage_banner')}</p>}
      {soundBlocked && (
        <p className="banner">
          {t('sound_blocked')} <button type="button" className="link-btn dark" onClick={() => session.resumeSound()}>{t('enable_sound')}</button>
        </p>
      )}
    </div>
  );
}

export function Toast({ lang }: { lang: Lang }) {
  const { notice } = useSession();
  return (
    <div className="toast-area" role="status" aria-live="polite">
      {notice && <p className="toast" data-testid="toast">{translator(lang)(notice.key)}</p>}
    </div>
  );
}
