// The world as a net of points: every country can join, not only two.
import world from './assets/world.json';

export type Point = [number, number];

/** Where the map stands: its centre and half its width. The outer ends bend down, like the edge of a globe. */
export interface MapFrame { x: number; y: number; half: number }

export const place = ([u, v]: readonly number[], { x, y, half }: MapFrame): Point => [x + u * half, y + (v + 0.3 * u * u - 0.08) * half];

const at = (i: number): Point => [world.points[i * 2], world.points[i * 2 + 1]];

export const CITIES: Point[] = Object.values(world.cities) as Point[];

export function drawNet(g: CanvasRenderingContext2D, frame: MapFrame, color: string, strength: number): void {
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = 1;
  g.globalAlpha = 0.34 * strength;
  g.beginPath();
  for (let i = 0; i < world.edges.length; i += 2) {
    g.moveTo(...place(at(world.edges[i]), frame));
    g.lineTo(...place(at(world.edges[i + 1]), frame));
  }
  g.stroke();
  g.globalAlpha = 0.85 * strength;
  g.beginPath();
  for (let i = 0; i < world.points.length / 2; i++) {
    const [x, y] = place(at(i), frame);
    g.moveTo(x + 1.3, y);
    g.arc(x, y, 1.3, 0, Math.PI * 2);
  }
  g.fill();
  g.globalAlpha = 1;
}

/** An arc between two places, as points, so that a pulse can run along it. */
export function arc(from: Point, to: Point): Point[] {
  const lift = Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.42;
  const top: Point = [(from[0] + to[0]) / 2, Math.min(from[1], to[1]) - lift];
  return Array.from({ length: 61 }, (_, i) => {
    const t = i / 60;
    const mix = (k: 0 | 1) => (1 - t) ** 2 * from[k] + 2 * t * (1 - t) * top[k] + t * t * to[k];
    return [mix(0), mix(1)];
  });
}

export const css = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Sizes a canvas for its element and the screen, and returns a context in CSS pixels. */
export function fit(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const scale = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext('2d')!;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  return g;
}
