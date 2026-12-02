// Bolinha de papel: sai da lixeira com um clique, dá para arrastar e arremessar (soltar com velocidade),
// quica nas paredes, no chão e nos claudinhos (quem leva bolada se assusta); claudinhos de folga e o gato
// correm atrás e chutam de volta. Parada muito tempo, volta para a lixeira. Só enfeite.
// A física é pura (testada em test/brincadeiras.test.ts): chão em (x, y), altura em z.

import type { Layout, Pt } from './room.ts';
import { CELL } from './room.ts';
import { mapaDePixels, retangulo } from './pixel.ts';
import { P } from './palette.ts';

export const GRAVIDADE = 220;
/** Quanto sobra da velocidade vertical a cada quique no chão. */
export const QUIQUE = 0.55;
/** Quanto sobra da velocidade a cada batida numa parede ou num móvel. */
export const REBOTE = 0.7;
/** Atrito no chão (por segundo). */
export const ATRITO = 2.2;
/** Parada no chão por este tempo, volta para a lixeira. */
export const PARADA_S = 12;
/** Mais rápida que isto, a bolinha assusta quem ela acerta. */
export const BOLADA_MIN = 30;
/** Altura até onde a bolinha acerta um claudinho (px do mundo). */
export const ALTURA_CLAUDINHO = 20;
export const RAIO_CLAUDINHO = 8;
const VMAX = 260;

export interface EstadoBola {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** segundos parada no chão */
  parada: number;
}

/** O chão onde a bolinha rola: limites e o que é bloqueado (mesas, móveis, parede, barra). */
export interface ChaoDaBola {
  W: number;
  H: number;
  wallH: number;
  /** o ponto (x, y) do chão está livre (nada em pé ali) */
  livre: (x: number, y: number) => boolean;
}

export function chaoDoLayout(l: Layout): ChaoDaBola {
  const g = l.grid;
  return {
    W: l.W,
    H: l.H,
    wallH: l.wallH,
    livre: (x, y) => g.free(Math.floor(x / CELL), Math.floor(y / CELL)),
  };
}

export function velocidade(b: EstadoBola): number {
  return Math.hypot(b.vx, b.vy);
}

export function noChao(b: EstadoBola): boolean {
  return b.z <= 0 && Math.abs(b.vz) < 1e-6;
}

/** A velocidade do arremesso a partir das últimas posições do ponteiro (px do mundo, ms), com teto. */
export function velocidadeDoArremesso(amostras: ReadonlyArray<{ x: number; y: number; t: number }>, janelaMs = 90): { vx: number; vy: number } {
  if (amostras.length < 2) return { vx: 0, vy: 0 };
  const fim = amostras[amostras.length - 1];
  let ini = amostras[0];
  for (const a of amostras) if (fim.t - a.t <= janelaMs) {
    ini = a;
    break;
  }
  const dt = (fim.t - ini.t) / 1000;
  if (dt <= 0) return { vx: 0, vy: 0 };
  let vx = (fim.x - ini.x) / dt;
  let vy = (fim.y - ini.y) / dt;
  const v = Math.hypot(vx, vy);
  if (v > VMAX) {
    vx = (vx / v) * VMAX;
    vy = (vy / v) * VMAX;
  }
  return { vx, vy };
}

export type EventoBola = 'quicou' | 'bateu' | 'parou';

/**
 * Um passo da física. Com movimento reduzido (`calm`), a bolinha não quica: vai direto ao chão e para.
 * Devolve o que aconteceu no passo (para o som e a poeirinha).
 */
export function passoDaBola(b: EstadoBola, dt: number, chao: ChaoDaBola, calm = false): EventoBola[] {
  const ev: EventoBola[] = [];
  if (calm) {
    const estava = b.z > 0 || velocidade(b) > 0;
    b.z = 0;
    b.vx = b.vy = b.vz = 0;
    assentar(b, chao);
    b.parada += dt;
    if (estava) ev.push('parou');
    return ev;
  }
  // altura
  if (b.z > 0 || b.vz !== 0) {
    b.vz -= GRAVIDADE * dt;
    b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      if (Math.abs(b.vz) > 25) {
        b.vz = -b.vz * QUIQUE;
        ev.push('quicou');
      } else b.vz = 0;
      // cada quique também freia o rolar
      b.vx *= 0.85;
      b.vy *= 0.85;
    }
  }
  // chão: x e y, batendo nas bordas e no que está em pé (só baixinha: no alto passa por cima)
  const nx = b.x + b.vx * dt;
  const ny = b.y + b.vy * dt;
  const minX = 3;
  const maxX = chao.W - 3;
  const minY = chao.wallH + 3;
  const maxY = chao.H - 3;
  let bateu = false;
  if (nx < minX || nx > maxX || (b.z < 12 && !chao.livre(nx, b.y))) {
    b.vx = -b.vx * REBOTE;
    bateu = true;
  } else b.x = nx;
  if (ny < minY || ny > maxY || (b.z < 12 && !chao.livre(b.x, ny))) {
    b.vy = -b.vy * REBOTE;
    bateu = true;
  } else b.y = ny;
  if (bateu && velocidade(b) > 8) ev.push('bateu');
  // rolando: atrito
  if (b.z <= 0) {
    const k = Math.max(0, 1 - ATRITO * dt);
    b.vx *= k;
    b.vy *= k;
    if (velocidade(b) < 3) {
      if (b.vx || b.vy) ev.push('parou');
      b.vx = b.vy = 0;
    }
  }
  if (b.z <= 0 && b.vz === 0 && b.vx === 0 && b.vy === 0) b.parada += dt;
  else b.parada = 0;
  return ev;
}

/** A bolinha ficou presa em algo bloqueado: vai para o ponto livre mais perto (anel por anel). */
export function assentar(b: EstadoBola, chao: ChaoDaBola): void {
  b.x = Math.min(Math.max(b.x, 3), chao.W - 3);
  b.y = Math.min(Math.max(b.y, chao.wallH + 3), chao.H - 3);
  if (chao.livre(b.x, b.y)) return;
  for (let r = CELL; r < 200; r += CELL) {
    for (let a = 0; a < 16; a++) {
      const x = b.x + Math.cos((a / 16) * Math.PI * 2) * r;
      const y = b.y + Math.sin((a / 16) * Math.PI * 2) * r;
      if (x >= 3 && x <= chao.W - 3 && y >= chao.wallH + 3 && y <= chao.H - 3 && chao.livre(x, y)) {
        b.x = x;
        b.y = y;
        return;
      }
    }
  }
}

/**
 * Bateu em alguém (pés em x, y)? Só rápida e baixinha. A bolinha volta refletida na direção de quem levou a
 * bolada e perde força. Devolve o índice de quem levou, ou -1.
 */
export function colisaoComClaudinhos(b: EstadoBola, alvos: ReadonlyArray<Pt>): number {
  if (b.z > ALTURA_CLAUDINHO || velocidade(b) < BOLADA_MIN) return -1;
  for (let i = 0; i < alvos.length; i++) {
    const a = alvos[i];
    const dx = b.x - a.x;
    const dy = (b.y - a.y) * 1.6;
    const d = Math.hypot(dx, dy);
    if (d >= RAIO_CLAUDINHO) continue;
    // só conta quem está na frente do movimento (a bola indo na direção dele)
    if (b.vx * -dx + b.vy * -dy <= 0) continue;
    const nx = d > 0.01 ? dx / d : -Math.sign(b.vx) || 1;
    const ny = d > 0.01 ? dy / d : 0;
    const dot = b.vx * nx + b.vy * ny;
    b.vx = (b.vx - 2 * dot * nx) * 0.6;
    b.vy = (b.vy - 2 * dot * ny) * 0.6;
    if (b.z <= 0) b.vz = 40;
    return i;
  }
  return -1;
}

/** Chute de quem alcançou a bolinha: para longe dele, na direção do meio da sala. */
export function chute(b: EstadoBola, de: Pt, meio: Pt, rand: () => number): void {
  let dx = meio.x - de.x + (rand() - 0.5) * 60;
  let dy = meio.y - de.y + (rand() - 0.5) * 40;
  const d = Math.hypot(dx, dy) || 1;
  dx /= d;
  dy /= d;
  const v = 80 + rand() * 50;
  b.vx = dx * v;
  b.vy = dy * v;
  b.vz = 50 + rand() * 30;
  b.z = Math.max(b.z, 0.1);
  b.parada = 0;
}

// ---------------------------------------------------------------------------
// Lixeira

/** A lixeira fica no chão, encostada na parede, à esquerda da porta. Caixa de desenho: x, y (topo), w, h. */
export function lixeiraDe(l: Layout): { x: number; y: number; w: number; h: number; boca: Pt } {
  const w = 9;
  const h = 11;
  const x = Math.round(l.door.x - 27);
  const y = l.wallH + 4 - h;
  return { x, y, w, h, boca: { x: x + Math.floor(w / 2), y: l.wallH + 8 } };
}

export function naLixeira(l: Layout, x: number, y: number): boolean {
  const c = lixeiraDe(l);
  return x >= c.x - 2 && x <= c.x + c.w + 2 && y >= c.y - 3 && y <= c.y + c.h + 1;
}

export function desenharLixeira(ctx: CanvasRenderingContext2D, l: Layout, realce = false): void {
  const c = lixeiraDe(l);
  ctx.fillStyle = 'rgba(12,6,3,0.3)';
  ctx.fillRect(c.x, c.y + c.h - 1, c.w + 1, 2);
  retangulo(ctx, c.x, c.y + 1, c.w, c.h - 1, P.metalDark);
  retangulo(ctx, c.x + 1, c.y + 2, c.w - 2, c.h - 3, P.metal);
  for (let i = 2; i < c.w - 1; i += 2) retangulo(ctx, c.x + i, c.y + 3, 1, c.h - 5, P.metalDark);
  retangulo(ctx, c.x - 1, c.y, c.w + 2, 2, P.metalDark);
  // papel aparecendo na boca
  retangulo(ctx, c.x + 2, c.y - 1, 2, 1, P.paper);
  retangulo(ctx, c.x + 5, c.y - 2, 2, 2, P.white);
  if (realce) {
    ctx.strokeStyle = P.paper;
    ctx.lineWidth = 1;
    ctx.strokeRect(c.x - 2.5, c.y - 3.5, c.w + 5, c.h + 5);
  }
}

// ---------------------------------------------------------------------------
// Desenho da bolinha

const BOLA = ['.kkk.', 'kwgwk', 'kgwwk', 'kwwgk', '.kkk.'];
export function spriteDaBola(): HTMLCanvasElement {
  return mapaDePixels('bola', BOLA, { k: P.grayDark, w: P.paper, g: '#d6cdb8' });
}

export function desenharBola(ctx: CanvasRenderingContext2D, b: EstadoBola, realce = false): void {
  // sombra no chão, menor quanto mais alto
  ctx.fillStyle = `rgba(12,6,3,${Math.max(0.12, 0.35 - b.z * 0.006)})`;
  ctx.fillRect(Math.round(b.x - 2), Math.round(b.y), 5, 1);
  const img = spriteDaBola();
  const x = Math.round(b.x - 2);
  const y = Math.round(b.y - b.z - 5);
  ctx.drawImage(img, x, y);
  if (realce) {
    ctx.strokeStyle = P.paper;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1.5, y - 1.5, 8, 8);
  }
}

export function naBola(b: EstadoBola, x: number, y: number): boolean {
  return Math.abs(x - b.x) <= 5 && y >= b.y - b.z - 8 && y <= b.y - b.z + 2;
}
