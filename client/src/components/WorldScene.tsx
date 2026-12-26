// The home picture. A voice leaves one world in its own colour, passes the star, and reaches the other world
// in the colour of the listener. Behind it, the net of all the other places.
import { useEffect, useRef } from 'react';
import cool from '../assets/world-a.webp';
import warm from '../assets/world-b.webp';
import { usePrefs, type Theme } from '../prefs';
import { arc, CITIES, css, drawNet, fit, place, type Point } from '../world';
import { STAR_PATH } from './Star';

const load = (src: string) => Object.assign(new Image(), { src });
const images = { warm: load(warm), cool: load(cool) };
const WORDS: [string, string][] = [['Xin chào', 'Hello'], ['Ý hay đó', 'Great idea'], ['Mình làm web nhé', "Let's build a website"], ['Cảm ơn bạn', 'Thank you']];

const LINES = 22;
const STEPS = 220;
/** One word needs this long from world to world, and then the answer comes back. */
const TRIP_MS = 6200;

type Palette = [number[], number[], number[]];
interface Look {
  /** The stream before and after the star. */
  from: Palette;
  to: Palette;
  /** The world at each end: which picture, and the colours laid over it (light side, dark side). */
  worlds: [{ ring: boolean; tint?: [string, string] }, { ring: boolean; tint?: [string, string] }];
}
const NIGHT: Look = { from: [[255, 92, 112], [255, 138, 92], [255, 200, 112]], to: [[108, 98, 255], [70, 142, 255], [86, 226, 206]], worlds: [{ ring: true }, { ring: false }] };
/** Every look has its own two worlds and its own stream between them. */
const LOOKS: Record<Theme, Look> = {
  night: NIGHT,
  day: NIGHT,
  nebula: {
    from: [[255, 74, 160], [232, 92, 255], [255, 176, 236]], to: [[116, 78, 255], [150, 116, 255], [112, 206, 255]],
    worlds: [{ ring: false, tint: ['#ff8fd0', '#c23bd6'] }, { ring: true, tint: ['#a9b4ff', '#6a3df0'] }],
  },
  aurora: {
    from: [[150, 232, 88], [82, 232, 136], [226, 255, 150]], to: [[18, 158, 170], [36, 214, 190], [104, 196, 255]],
    worlds: [{ ring: true, tint: ['#d9f58a', '#2fae5c'] }, { ring: false, tint: ['#7ff0dc', '#0f8f9e'] }],
  },
  dusk: {
    from: [[255, 62, 66], [255, 112, 54], [255, 208, 104]], to: [[196, 54, 128], [255, 104, 134], [255, 176, 96]],
    worlds: [{ ring: false, tint: ['#ffb46a', '#d8402e'] }, { ring: true, tint: ['#ff9ab0', '#a82a6c'] }],
  },
};

/** The planet picture in other colours; its light, shade and clouds stay. */
function tinted(image: HTMLImageElement, tint?: [string, string]): CanvasImageSource {
  if (!tint) return image;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
  const { width, height } = canvas;
  const g = canvas.getContext('2d')!;
  g.drawImage(image, 0, 0);
  const color = g.createLinearGradient(0, height * 0.2, width * 0.3, height * 0.8);
  color.addColorStop(0, tint[0]);
  color.addColorStop(1, tint[1]);
  g.globalCompositeOperation = 'color';
  g.globalAlpha = 0.88;
  g.fillStyle = color;
  g.fillRect(0, 0, width, height);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(image, 0, 0);
  return canvas;
}

const blend = (colors: number[][], t: number) => {
  const x = Math.min(0.999, Math.max(0, t)) * (colors.length - 1);
  const [a, b] = [colors[Math.floor(x)], colors[Math.floor(x) + 1]];
  return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * (x % 1))).join(' ')})`;
};

interface Scene { x: number; y: number; r: number }

/** The S from the warm world (t = 0) through the star (t = 0.5) to the cool world (t = 1). */
function path(t: number, { x, y, r }: Scene): Point {
  const first = t < 0.5;
  const turn = (first ? -14 - 256 * (t * 2) : -90 + 256 * (t * 2 - 1)) * (Math.PI / 180);
  return [x + Math.cos(turn) * r * 1.24, y + (first ? -r : r) + Math.sin(turn) * r];
}

/** Lines of the stream: spread out on the way, close together at the star. */
function stream(scene: Scene): Point[][] {
  const width = (t: number) => scene.r * (0.02 + 0.2 * Math.sin(Math.PI * Math.min(1, Math.abs(t - 0.5) * 2)) ** 0.8);
  return Array.from({ length: LINES }, (_, line) => {
    const share = (line / (LINES - 1)) * 2 - 1;
    return Array.from({ length: STEPS + 1 }, (_, i) => {
      const t = i / STEPS;
      const [x, y] = path(t, scene);
      const [x2, y2] = path(Math.min(1, t + 0.002), scene);
      const [x1, y1] = path(Math.max(0, t - 0.002), scene);
      const length = Math.hypot(x2 - x1, y2 - y1) || 1;
      const offset = width(t) * (share * Math.cos(t * 5.2 - 0.5) + 0.3 * share * share * Math.sin(t * 9));
      return [x - ((y2 - y1) / length) * offset, y + ((x2 - x1) / length) * offset];
    });
  });
}

/** The stream as one thick stroke, at 1/shrink of the size, enlarged in steps. */
function blurred(scene: Scene, { from, to }: Look, w: number, h: number, shrink: number, width: number): HTMLCanvasElement {
  let picture = document.createElement('canvas');
  picture.width = Math.ceil(w / shrink);
  picture.height = Math.ceil(h / shrink);
  const g = picture.getContext('2d')!;
  g.scale(picture.width / w, picture.height / h);
  g.lineWidth = width;
  for (let i = 0; i < STEPS; i += 2) {
    const t = i / STEPS;
    g.strokeStyle = t < 0.5 ? blend(from, t * 2) : blend(to, 2 - t * 2);
    g.beginPath();
    g.moveTo(...path(t, scene));
    g.lineTo(...path(Math.min(1, t + 2.6 / STEPS), scene));
    g.stroke();
  }
  while (picture.width < w / 2) {
    const larger = document.createElement('canvas');
    larger.width = picture.width * 2;
    larger.height = picture.height * 2;
    const next = larger.getContext('2d')!;
    next.imageSmoothingQuality = 'high';
    next.drawImage(picture, 0, 0, larger.width, larger.height);
    picture = larger;
  }
  return picture;
}

export function WorldScene() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { theme } = usePrefs();

  useEffect(() => {
    const element = canvas.current!;
    const base = document.createElement('canvas');
    const front = document.createElement('canvas');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dark = theme !== 'day';
    const look = LOOKS[theme];
    const roads = theme === 'night' || theme === 'day' ? ['#7cb4ff', '#ffb27d'] : [blend(look.to, 0.6), blend(look.from, 0.7)];
    let scene: Scene = { x: 0, y: 0, r: 0 };
    let lines: Point[][] = [];
    let arcs: Point[][] = [];
    let size: [number, number] = [0, 0];
    let frame = 0;

    const build = () => {
      const [w, h] = [element.clientWidth, element.clientHeight];
      if (!w || !h) return;
      size = [w, h];
      scene = { x: w * 0.735, y: h * 0.5, r: Math.min(h * 0.19, w * 0.125) };
      lines = stream(scene);
      const map = { x: w * 0.515, y: h * 0.56, half: Math.max(w * 0.5, h * 0.8) };
      const [home, ...cities] = CITIES.map((c) => place(c, map));
      arcs = cities.map((c) => arc(home, c));

      const g = fit(base, w, h);
      drawNet(g, map, css('--net'), 1);
      g.lineWidth = 1.2;
      arcs.forEach((points, i) => {
        g.globalAlpha = dark ? 0.32 : 0.4;
        g.strokeStyle = roads[i % 2 ? 0 : 1];
        g.beginPath();
        points.forEach((p, k) => (k ? g.lineTo(...p) : g.moveTo(...p)));
        g.stroke();
      });
      for (const [x, y] of [home, ...cities]) {
        const glow = g.createRadialGradient(x, y, 0, x, y, 16);
        glow.addColorStop(0, dark ? 'rgb(150 200 255 / 0.9)' : 'rgb(60 110 240 / 0.75)');
        glow.addColorStop(0.18, dark ? 'rgb(110 170 255 / 0.5)' : 'rgb(60 110 240 / 0.35)');
        glow.addColorStop(1, 'rgb(90 150 255 / 0)');
        g.globalAlpha = 1;
        g.fillStyle = glow;
        g.fillRect(x - 16, y - 16, 32, 32);
      }

      // A soft light around the stream: drawn very small, then stretched, which blurs it in every browser.
      g.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      for (const [shrink, spread, alpha] of [[14, 0.3, 0.34], [44, 0.6, 0.5]]) {
        g.globalAlpha = dark ? alpha : alpha * 0.8;
        g.drawImage(blurred(scene, look, w, h, shrink, scene.r * spread), 0, 0, w, h);
      }
      lines.forEach((line, k) => {
        const share = k / (LINES - 1);
        for (const [from, to, colors] of [[0, STEPS / 2, look.from], [STEPS / 2, STEPS, look.to]] as const) {
          g.globalAlpha = (dark ? 0.5 : 0.75) + 0.3 * Math.sin(share * Math.PI);
          g.lineWidth = dark ? 1.5 : 1.7;
          g.strokeStyle = blend(colors, share);
          g.beginPath();
          for (let i = from; i <= to; i++) (i === from ? g.moveTo(...line[i]) : g.lineTo(...line[i]));
          g.stroke();
        }
      });

      const f = fit(front, w, h);
      look.worlds.forEach(({ ring, tint }, t) => {
        const [image, size] = ring ? [images.warm, 0.36 * 2.25] : [images.cool, 0.43 * 1.3];
        const [x, y] = path(t, scene);
        const half = scene.r * size;
        if (image.complete && image.naturalWidth) f.drawImage(tinted(image, tint), x - half, y - half, half * 2, half * 2);
      });
      paint(performance.now());
    };

    const star = (g: CanvasRenderingContext2D, now: number) => {
      const beat = 1 + 0.05 * Math.sin(now / 520);
      const r = scene.r * 0.46 * beat;
      const glow = g.createRadialGradient(scene.x, scene.y, 0, scene.x, scene.y, r * 1.9);
      glow.addColorStop(0, dark ? 'rgb(255 250 235 / 0.75)' : 'rgb(255 255 255 / 0.95)');
      glow.addColorStop(0.3, dark ? 'rgb(190 215 255 / 0.22)' : 'rgb(255 255 255 / 0.5)');
      glow.addColorStop(1, 'rgb(160 190 255 / 0)');
      g.fillStyle = glow;
      g.fillRect(scene.x - r * 2, scene.y - r * 2, r * 4, r * 4);
      const color = g.createLinearGradient(3, 2, 21, 22);
      for (const [stop, value] of (look === NIGHT ? [[0.1, '#ff8a6b'], [0.42, '#ffd28a'], [0.58, '#79e6dc'], [0.95, '#6f86ff']] : [[0.1, blend(look.from, 0.3)], [0.42, blend(look.from, 1)], [0.58, blend(look.to, 1)], [0.95, blend(look.to, 0.3)]]) as [number, string][]) color.addColorStop(stop, value);
      g.save();
      g.translate(scene.x, scene.y);
      g.scale(r / 12, r / 12);
      g.translate(-12, -12);
      g.fillStyle = color;
      g.fill(new Path2D(STAR_PATH));
      g.translate(12, 12);
      g.scale(0.5, 0.5);
      g.translate(-12, -12);
      g.fillStyle = '#ffffff';
      g.fill(new Path2D(STAR_PATH));
      g.restore();
    };

    /** The words of one speaker, which change language at the star. */
    const word = (g: CanvasRenderingContext2D, now: number) => {
      const trip = Math.floor(now / TRIP_MS);
      const t = (now % TRIP_MS) / TRIP_MS;
      const back = trip % 2 === 1;
      const pair = WORDS[trip % WORDS.length];
      const passed = t > 0.5;
      const text = pair[(passed ? 1 : 0) ^ (back ? 1 : 0)];
      const along = 0.09 + 0.82 * t;
      const [x, y] = path(back ? 1 - along : along, scene);
      const near = Math.min(1, Math.abs(t - 0.5) / 0.07) * Math.min(1, t / 0.06) * Math.min(1, (1 - t) / 0.06);
      g.font = `600 ${Math.round(Math.max(14, scene.r * 0.115))}px 'Be Vietnam Pro', sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const wide = g.measureText(text).width + 30;
      const high = Math.max(34, scene.r * 0.24);
      g.save();
      g.globalAlpha = near;
      g.translate(x, y);
      g.scale(0.7 + 0.3 * near, 0.7 + 0.3 * near);
      g.beginPath();
      g.roundRect(-wide / 2, -high / 2, wide, high, high / 2);
      g.fillStyle = (back ? !passed : passed) ? '#cfe2ff' : '#ffe0c2';
      g.shadowColor = 'rgb(3 5 14 / 0.4)';
      g.shadowBlur = 18;
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = '#10131f';
      g.fillText(text, 0, 1);
      g.restore();
    };

    const pulse = (g: CanvasRenderingContext2D, line: Point[], head: number, tail: number, width: number, color: (i: number) => string) => {
      g.lineWidth = width;
      for (let k = 0; k < tail; k++) {
        const [from, to] = [line[head - k - 1], line[head - k]];
        if (!from || !to) continue;
        g.globalAlpha = 1 - k / tail;
        g.strokeStyle = color(head - k);
        g.beginPath();
        g.moveTo(...from);
        g.lineTo(...to);
        g.stroke();
      }
    };

    const paint = (now: number) => {
      const [w, h] = size;
      if (!w) return;
      if (element.width !== base.width || element.height !== base.height) {
        element.width = base.width;
        element.height = base.height;
      }
      const g = element.getContext('2d')!;
      const scale = element.width / w;
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, w, h);
      g.drawImage(base, 0, 0, w, h);
      arcs.forEach((line, i) => pulse(g, line, Math.floor((now * 0.02 + i * 53) % 190), 12, 2, () => (roads[i % 2 ? 0 : 1])));
      for (let i = 0; i < LINES; i += 2) {
        const head = Math.floor((now * 0.05 + i * 71) % (STEPS + 90));
        const share = i / (LINES - 1);
        pulse(g, lines[i], head, 18, 2.4, (k) => (dark ? '#fff6e8' : blend(k < STEPS / 2 ? look.from : look.to, share)));
      }
      g.globalAlpha = 1;
      g.drawImage(front, 0, 0, w, h);
      star(g, now);
      word(g, now);
      g.globalAlpha = 1;
    };

    const loop = (now: number) => {
      paint(now);
      frame = requestAnimationFrame(loop);
    };
    const observer = new ResizeObserver(build);
    observer.observe(element);
    for (const image of Object.values(images)) image.addEventListener('load', build);
    build();
    if (still) paint(TRIP_MS * 0.25);
    else frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const image of Object.values(images)) image.removeEventListener('load', build);
    };
  }, [theme]);

  return <canvas ref={canvas} className="world-scene" aria-hidden="true" />;
}
