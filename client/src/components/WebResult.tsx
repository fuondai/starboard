import { useState } from 'react';
import type { Attachment, Suggestion } from '../../../shared/types';
import { MapIcon, WebIcon } from './icons';

/** The search text of a Google Maps suggestion. */
const mapQuery = (page: Suggestion): string | null =>
  page.source === 'Google Maps' && URL.canParse(page.url) ? new URL(page.url).searchParams.get('query') : null;

export const isMap = (page: Suggestion): boolean => mapQuery(page) !== null;

/** The picture of a page. Pages without one, or with a broken one, show what kind of page it is. */
export function Thumb({ page }: { page: Suggestion }) {
  const [broken, setBroken] = useState(false);
  const place = mapQuery(page);
  if (place) {
    // Google's own small map. Clicks go through to the card, so it acts like a picture.
    return <iframe className="map" src={`https://maps.google.com/maps?${new URLSearchParams({ q: place, output: 'embed' })}`} title={page.title} tabIndex={-1} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />;
  }
  if (page.image && !broken) return <img src={page.image} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return <span className="thumb-icon">{page.source === 'Google Maps' ? <MapIcon /> : <WebIcon />}</span>;
}

/** What a person put on their card. It has a fixed height, so the board does not jump while pictures load. */
export function Attached({ item }: { item: Attachment }) {
  if (item.kind === 'image') return <img className="attached-image" src={item.src} alt="" draggable={false} />;
  return (
    <a className="attached-link nodrag" href={item.url} target="_blank" rel="noreferrer">
      <Thumb page={item} />
      <span><strong>{item.title}</strong><small>{item.source}</small></span>
    </a>
  );
}
