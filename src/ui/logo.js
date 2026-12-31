// The name in the main menu turns in 3D with the pointer: it looks at the pointer, away from it, or stands still.
import { useEffect } from 'react';

const TURN = { normal: 11, full: 18 }; // degrees at the edge of the window; other levels stand still

export function useLogoTurn(ref, motion, way = 'follow') {
  useEffect(() => {
    const most = TURN[motion]; const node = ref.current;
    if (!most || !node || way === 'still' || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let [x, y, toX, toY, timer, last] = [0, 0, 0, 0, 0, 0];
    const step = now => {
      const part = 1 - Math.exp(-Math.min(now - last, 60) / 110); last = now;
      x += (toX - x) * part; y += (toY - y) * part;
      const still = Math.abs(toX - x) + Math.abs(toY - y) < 0.001;
      if (still) { x = toX; y = toY; }
      node.style.setProperty('--turn-x', x.toFixed(4)); node.style.setProperty('--turn-y', y.toFixed(4));
      timer = still ? 0 : requestAnimationFrame(step);
    };
    const go = (nextX, nextY) => { toX = nextX; toY = nextY; if (!timer) { last = performance.now(); timer = requestAnimationFrame(step); } };
    const move = event => {
      if (event.pointerType === 'touch' || document.documentElement.dataset.opening !== undefined) return;
      const box = node.parentElement.getBoundingClientRect(); const middle = [box.left + box.width / 2, box.top + node.offsetHeight / 2];
      const limit = value => Math.max(-1, Math.min(1, value)) * (way === 'opposite' ? 1 : -1);
      go(limit((event.clientX - middle[0]) / (innerWidth / 2)), limit((event.clientY - middle[1]) / (innerHeight / 2)));
    };
    const rest = () => go(0, 0);
    node.style.setProperty('--turn', `${most}deg`); node.dataset.turns = '';
    window.addEventListener('pointermove', move, { passive: true }); document.documentElement.addEventListener('pointerleave', rest); window.addEventListener('blur', rest);
    return () => {
      cancelAnimationFrame(timer); window.removeEventListener('pointermove', move); document.documentElement.removeEventListener('pointerleave', rest); window.removeEventListener('blur', rest);
      delete node.dataset.turns; for (const name of ['--turn', '--turn-x', '--turn-y']) node.style.removeProperty(name);
    };
  }, [ref, motion, way]);
}
