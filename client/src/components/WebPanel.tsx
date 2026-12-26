import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, Lang } from '../../../shared/types';
import { translator } from '../i18n';
import { smallImage } from '../image';
import { session } from '../net/session';
import { CloseIcon } from './icons';
import { isMap, Thumb } from './WebResult';

const google = (query: string, images: boolean) =>
  `https://www.google.com/search?${new URLSearchParams({ q: query, ...(images ? { udm: '2' } : {}) })}`;

/** Real pages, places and pictures for one of your ideas. The one you choose goes on the board for everyone. */
export function WebPanel({ card, number, lang, close }: { card: Card; number: number; lang: Lang; close: () => void }) {
  const t = translator(lang);
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const query = card.googleQuery || card.textEn || card.text;

  const attach = (url: string) => {
    session.send({ type: 'attach_link', cardId: card.id, url });
    close();
  };
  const useImage = useCallback((image: Blob) => {
    smallImage(image).then(
      (src) => {
        session.send({ type: 'attach_image', cardId: card.id, src });
        close();
      },
      () => setProblem(true),
    );
  }, [card.id, close]);

  // An image copied anywhere can be pasted while the panel is open, wherever the cursor is.
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const image = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (!image) return;
      event.preventDefault();
      useImage(image);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [useImage]);

  return (
    <aside className="web-panel" aria-label={t('web_title', { n: number })} data-testid="web-panel">
      <header>
        <h2>{t('web_title', { n: number })}</h2>
        <button type="button" className="icon-btn" aria-label={t('close')} title={t('close')} onClick={close}><CloseIcon /></button>
      </header>
      {card.suggestions.length > 0 && (
        <ul>
          {card.suggestions.map((page) => (
            <li key={page.url}>
              <button type="button" className={`web-result ${isMap(page) ? 'wide' : ''}`} onClick={() => attach(page.url)}>
                <Thumb page={page} />
                <span><strong>{page.title}</strong>{page.note && <span className="note">{page.note}</span>}<small>{page.source}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => {
        e.preventDefault();
        const url = address.trim();
        if (/^https?:\/\/\S+$/.test(url) && URL.canParse(url)) attach(url);
        else setProblem(true);
      }}>
        <input value={address} placeholder={t('paste_here')} aria-label={t('paste_here')} onChange={(e) => { setAddress(e.target.value); setProblem(false); }} />
        {address.trim() && <button type="submit" className="btn small primary">{t('attach')}</button>}
      </form>
      {problem && <p className="problem">{t('paste_problem')}</p>}
      <footer>
        <a className="btn small" target="_blank" rel="noreferrer" href={google(query, false)}>Google</a>
        <a className="btn small" target="_blank" rel="noreferrer" href={google(query, true)}>{t('google_images')}</a>
        <button type="button" className="btn small" onClick={() => file.current?.click()}>{t('upload_image')}</button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && useImage(e.target.files[0])} />
      </footer>
    </aside>
  );
}
