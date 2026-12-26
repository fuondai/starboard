import { describe, expect, it } from 'vitest';
import { fromWikipedia, mapsSuggestion, preview, readPreview, unique } from '../../server/suggest';

describe('suggestions from the web', () => {
  it('reads title, description and picture of a page', () => {
    const html = `<head><title>x</title><meta content="Tom &amp; Jerry&#39;s" property="og:title">
      <meta name='description' content='Find a "room"'><meta property="og:image" content="/cover.png"></head>`;
    expect(readPreview(html, 'https://www.example.com/a')).toEqual({
      title: "Tom & Jerry's", note: 'Find a "room"', url: 'https://www.example.com/a', source: 'example.com', image: 'https://www.example.com/cover.png',
    });
  });
  it('falls back to the page title and drops unusable pictures', () => {
    const page = readPreview('<title> Plain\n page </title><meta property="og:image" content="javascript:alert(1)">', 'https://example.com/');
    expect(page).toMatchObject({ title: 'Plain page', image: null });
  });
  it.each(['http://127.0.0.1/', 'http://[::1]/', 'http://192.168.1.1/', 'http://169.254.169.254/latest', 'http://localhost:3000/', 'file:///etc/passwd'])('never opens %s', async (url) => {
    await expect(preview(url)).rejects.toThrow();
  });
  it('orders Wikipedia articles and skips lists of meanings', () => {
    const list = fromWikipedia([
      { index: 2, title: 'B', fullurl: 'https://en.wikipedia.org/wiki/B' },
      { index: 1, title: 'A', description: 'Topics referred to by the same term (disambiguation)', fullurl: 'https://en.wikipedia.org/wiki/A' },
      { index: 3, title: 'C', description: 'design tool', fullurl: 'https://en.wikipedia.org/wiki/C', thumbnail: { source: 'https://upload.wikimedia.org/c.png' } },
    ]);
    expect(list.map((s) => s.title)).toEqual(['B', 'C']);
    expect(list[1].image).toBe('https://upload.wikimedia.org/c.png');
  });
  it('opens Google Maps with the place filled in, and never shows a page twice', () => {
    const place = mapsSuggestion('quán cà phê gần VinUni');
    expect(new URL(place.url).searchParams.get('query')).toBe('quán cà phê gần VinUni');
    expect(unique([place, place])).toHaveLength(1);
  });
});
