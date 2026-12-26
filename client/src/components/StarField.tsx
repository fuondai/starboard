// The sky behind every screen. Three layers, each drawn once; only their brightness changes, so it costs nothing.
import { useEffect, useRef } from 'react';
import { usePrefs } from '../prefs';
import { css, fit } from '../world';

const LAYERS = [0, 1, 2];
/** One star for this many square pixels. */
const AREA = 2100;

/** The same numbers every time, so the sky does not change when the window is resized a little. */
function numbers(seed: number) {
  let state = seed * 7919 + 17;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

function draw(canvas: HTMLCanvasElement, layer: number, strength: number): void {
  const [w, h] = [innerWidth, innerHeight];
  const g = fit(canvas, w, h);
  const next = numbers(layer + 1);
  const colors = [css('--star'), css('--star'), css('--star-warm'), css('--star-cool')];
  const count = Math.round((w * h) / AREA / LAYERS.length);
  for (let i = 0; i < count; i++) {
    const x = next() * w;
    // Every third star gathers along a band across the sky.
    const y = i % 3 ? next() * h : h * (0.82 - 0.62 * (x / w)) + (next() + next() + next() - 1.5) * h * 0.24;
    const bright = next() ** 3;
    g.globalAlpha = strength * (0.3 + 0.7 * bright);
    g.fillStyle = colors[Math.floor(next() * colors.length)];
    g.beginPath();
    g.arc(x, y, 0.45 + 1.05 * bright, 0, Math.PI * 2);
    g.fill();
    if (bright < 0.8) continue;
    // The brightest ones get a thin cross of light.
    const ray = 4 + 7 * next();
    g.globalAlpha = strength * 0.55;
    g.fillRect(x - ray, y - 0.3, ray * 2, 0.6);
    g.fillRect(x - 0.3, y - ray, 0.6, ray * 2);
  }
}

export function StarField() {
  const field = useRef<HTMLDivElement>(null);
  const { theme, stars } = usePrefs();
  useEffect(() => {
    if (!stars) return;
    const paint = () => [...field.current!.children].forEach((c, layer) => draw(c as HTMLCanvasElement, layer, Number(css('--star-strength'))));
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [theme, stars]);
  return stars && <div ref={field} className="star-field" aria-hidden="true">{LAYERS.map((layer) => <canvas key={layer} />)}</div>;
}
