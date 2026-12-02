// Texto na fonte bitmap da sala, como <canvas>, para títulos da interface.

import { textSprite } from '../font.ts';

export function pixelText(text: string, color: string, scale: number, shadow?: string): HTMLCanvasElement {
  const src = textSprite(text, color, shadow);
  const c = document.createElement('canvas');
  c.width = src.width * scale;
  c.height = src.height * scale;
  c.className = 'pixeltext';
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', text);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
