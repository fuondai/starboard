import { useState, type ReactNode } from 'react';
import type { Tone } from '../../../shared/rude';
import type { T } from '../i18n';
import { useSession } from '../net/useSession';
import { usePrefs } from '../prefs';

/** Folds away words that are aimed at a person. Whoever wrote them is asked, in private, to talk about the idea instead. */
export function Attack({ by, t, children }: { by: { authorId: string; tone: Tone }; t: T; children: ReactNode }) {
  const { filter } = usePrefs();
  const { you } = useSession();
  const [shown, setShown] = useState(false);
  if (!filter || !by.tone.attack) return children;
  if (by.authorId === you) return <>{children}<p className="attack" data-testid="attack">{t('attack_mine')}</p></>;
  if (shown) return children;
  return <p className="attack" data-testid="attack">{t('attack_hidden')} <button type="button" className="card-action nodrag" onClick={() => setShown(true)}>{t('show_anyway')}</button></p>;
}
