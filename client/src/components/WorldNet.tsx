// The quiet version of the world net, behind forms and the empty board.
import { useEffect, useRef } from 'react';
import { usePrefs } from '../prefs';
import { css, drawNet, fit } from '../world';

export function WorldNet() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { theme } = usePrefs();
  useEffect(() => {
    const element = canvas.current!;
    const draw = () => {
      const [w, h] = [element.clientWidth, element.clientHeight];
      if (w && h) drawNet(fit(element, w, h), { x: w / 2, y: h * 0.5, half: Math.max(w * 0.52, h * 0.7) }, css('--net'), 0.6);
    };
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [theme]);
  return <canvas ref={canvas} className="world-net" aria-hidden="true" />;
}
