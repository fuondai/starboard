// The Starboard star: a warm voice comes in on one side and leaves on the other side in another colour.
import { useId } from 'react';

export const STAR_PATH = 'M12 0C12.9 7.4 16.6 11.1 24 12 16.6 12.9 12.9 16.6 12 24 11.1 16.6 7.4 12.9 0 12 7.4 11.1 11.1 7.4 12 0Z';

export function Star({ size = 22 }: { size?: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={id} x1="0.15" y1="0.1" x2="0.85" y2="0.9">
          <stop offset="0.1" stopColor="#ff8a6b" /><stop offset="0.42" stopColor="#ffc876" /><stop offset="0.58" stopColor="#62d9d2" /><stop offset="0.95" stopColor="#6f86ff" />
        </linearGradient>
      </defs>
      <path d={STAR_PATH} fill={`url(#${id})`} />
    </svg>
  );
}
