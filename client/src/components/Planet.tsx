// Original, simple planets. Each person has one colour (set in styles.css) and one surface shape.
import { useId, type CSSProperties } from 'react';

export const personColor = (color: number) => `var(--p${color % 6})`;

/** Gives an element the colours of its person: --s is the planet, --k a card, --c is readable as text. */
export const personStyle = (color: number) => ({ '--s': `var(--s${color % 6})`, '--k': `var(--k${color % 6})`, '--c': personColor(color) }) as CSSProperties;

/** The background of one card: a large piece of its person's planet. Place, size and turn differ from card to card. */
export function CardSky({ id, color }: { id: string; color: number }) {
  const seed = [...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7);
  const size = 150 + (seed % 5) * 22;
  const style: CSSProperties = {
    width: size, height: size, right: -size * (0.3 + (seed % 3) * 0.08), rotate: `${(seed % 12) * 30}deg`,
    ...([{ top: -size * 0.42 }, { bottom: -size * 0.45 }, { top: `calc(50% - ${size / 2}px)` }][seed % 3]),
  };
  return <span className="card-sky" aria-hidden="true"><span style={style}><Planet color={color} size={size} /></span></span>;
}

export function Planet({ color, size = 20 }: { color: number; size?: number }) {
  const id = useId();
  const kind = color % 6;
  const fill = `var(--s${kind})`;
  const mix = (other: string, share: number) => ({ stopColor: `color-mix(in oklab, ${fill} ${share}%, ${other})` });
  const dark = `color-mix(in oklab, ${fill} 45%, #1a1440)`;
  const ring = { cx: 12, cy: 12, rx: 11.2, ry: 3.4, fill: 'none', stroke: `color-mix(in oklab, ${fill} 70%, #fff)`, strokeWidth: 1.5, transform: 'rotate(-20 12 12)' };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <defs>
        <radialGradient id={`${id}b`} cx="0.34" cy="0.28" r="0.85">
          <stop offset="0" style={mix('#fff', 45)} />
          <stop offset="0.45" style={mix('#fff', 100)} />
          <stop offset="1" style={mix('#1a1440', 42)} />
        </radialGradient>
        <clipPath id={`${id}c`}><circle cx="12" cy="12" r="8" /></clipPath>
        {/* The near half of a ring passes in front of the planet. */}
        <clipPath id={`${id}f`}><path d="M0 16.4 24 7.6V24H0Z" /></clipPath>
      </defs>
      {kind === 0 && <ellipse {...ring} />}
      <circle cx="12" cy="12" r="8" fill={`url(#${id}b)`} />
      <g clipPath={`url(#${id}c)`} stroke={dark} strokeOpacity="0.55" fill="none">
        {kind === 1 && <path d="M3 9.4c5 1.6 12 1.4 18-.6M3 14.6c6 1.8 13 1.4 18-.8" strokeWidth="1.9" />}
        {kind === 2 && <g fill={dark} fillOpacity="0.5" stroke="none"><circle cx="9.2" cy="10.4" r="2.1" /><circle cx="14.8" cy="14.8" r="1.5" /><circle cx="14.6" cy="8" r="1" /></g>}
        {kind === 3 && <path d="M5 6.5c3 5 9 7 15 5.5M4 13c4 4 8 5 12 5" strokeWidth="2" />}
        {kind === 5 && <path d="M12 4c-3.4 4-3.4 12 0 16M17 5c-1.6 4-1.6 10 0 14" strokeWidth="1.6" />}
      </g>
      {kind === 0 && <g clipPath={`url(#${id}f)`}><ellipse {...ring} /></g>}
      {kind === 4 && <circle cx="20.6" cy="5.2" r="2.3" fill={`url(#${id}b)`} />}
    </svg>
  );
}
