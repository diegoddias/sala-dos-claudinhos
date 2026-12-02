// Pegar um claudinho no colo: segurar x clicar, onde pode cair, a queda e a poeirinha.

import { describe, expect, it } from 'vitest';
import { CELL, computeLayout, type Layout } from '../web/src/room.ts';
import {
  DUST_LIFE, DUST_MAX, DUST_MIN, DustPool, FALL_TIME, HOLD_MS, LIFT_PX, LIFT_TIME, MOVE_PX, PressGesture, REBOUND_TIME,
  SQUASH_TIME, clampDrop, dropLift, dropSquash, dropTotal, fallTime, holdLift,
} from '../web/src/drag.ts';

describe('segurar x clicar', () => {
  it('soltar rápido e parado é clique', () => {
    const g = new PressGesture(100, 100, 0);
    expect(g.poll(HOLD_MS - 1)).toBe(false);
    expect(g.move(103, 102, 120)).toBe(false); // tremidinha da mão não conta
    expect(g.release()).toBe('click');
  });

  it(`segurar ${HOLD_MS} ms levanta (uma vez só)`, () => {
    const g = new PressGesture(100, 100, 1000);
    expect(g.poll(1000 + HOLD_MS - 1)).toBe(false);
    expect(g.poll(1000 + HOLD_MS)).toBe(true);
    expect(g.poll(1000 + HOLD_MS + 50)).toBe(false);
    expect(g.dragging).toBe(true);
    expect(g.release()).toBe('drop');
  });

  it(`mexer mais de ${MOVE_PX} px antes do tempo também levanta`, () => {
    const g = new PressGesture(0, 0, 0);
    expect(g.move(MOVE_PX, 0, 10)).toBe(false); // no limite ainda é clique
    expect(g.move(MOVE_PX * 0.8, MOVE_PX * 0.8, 20)).toBe(true); // diagonal passa de 6
    expect(g.move(40, 40, 30)).toBe(false);
    expect(g.release()).toBe('drop');
  });

  it('o movimento também confere o tempo', () => {
    const g = new PressGesture(0, 0, 0);
    expect(g.move(1, 1, HOLD_MS + 5)).toBe(true);
  });
});

/** 1280×720 com a barra de controles embaixo, no meio. */
const BAR = { x: 400, y: 660, w: 480, h: 52 };
const layouts: Array<[string, Layout]> = [
  ['paisagem', computeLayout(1280, 720, 12, 72, BAR)],
  ['retrato', computeLayout(1080, 1920, 14, 72, { x: 300, y: 1850, w: 480, h: 60 })],
  ['paisagem cheia', computeLayout(1920, 1080, 30, 80, { x: 700, y: 1010, w: 520, h: 60 })],
];

function walkable(l: Layout, p: { x: number; y: number }): boolean {
  const c = Math.floor(p.x / CELL);
  const r = Math.floor(p.y / CELL);
  const g = l.grid;
  return g.free(c, r) && g.free(c - 1, r) && g.free(c + 1, r) && g.free(c, r + 1);
}
function inBox(p: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;
}

describe('onde pode cair', () => {
  for (const [name, l] of layouts) {
    it(`${name}: ponto bom fica onde está`, () => {
      const p = l.grid.randomFree(() => 0.37, l.wallH + 10);
      expect(walkable(l, p)).toBe(true);
      expect(clampDrop(l, p.x + 0.3, p.y + 0.2)).toEqual({ x: p.x + 0.3, y: p.y + 0.2 });
    });

    it(`${name}: varrendo a sala inteira, sempre cai em chão livre, dentro da sala e fora da barra`, () => {
      expect(l.controls).not.toBeNull();
      for (let y = -20; y <= l.H + 20; y += 5) {
        for (let x = -20; x <= l.W + 20; x += 7) {
          const p = clampDrop(l, x, y);
          expect(walkable(l, p), `${x},${y} -> ${p.x},${p.y}`).toBe(true);
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThan(l.W);
          expect(p.y).toBeGreaterThan(l.wallH);
          expect(p.y).toBeLessThan(l.H);
          expect(inBox(p, l.controls!), `${x},${y} sob a barra`).toBe(false);
        }
      }
    });

    it(`${name}: em cima de uma mesa vai para o chão mais perto`, () => {
      const d = l.desks[0];
      const p = clampDrop(l, d.cx, d.top + 26);
      expect(walkable(l, p)).toBe(true);
      expect(Math.hypot(p.x - d.cx, p.y - (d.top + 26))).toBeLessThan(20);
    });
  }

  it('solto em cima da barra de controles fica acima dela', () => {
    const l = layouts[0][1];
    const c = l.controls!;
    const p = clampDrop(l, c.x + c.w / 2, c.y + c.h / 2);
    expect(p.y).toBeLessThan(c.y);
    expect(Math.abs(p.x - (c.x + c.w / 2))).toBeLessThan(CELL);
  });
});

describe('levantar, cair e pousar', () => {
  it('sobe até o colo em LIFT_TIME e fica lá (8 a 12 px)', () => {
    expect(LIFT_PX).toBeGreaterThanOrEqual(8);
    expect(LIFT_PX).toBeLessThanOrEqual(12);
    expect(holdLift(0)).toBe(0);
    let prev = 0;
    for (let t = 0; t <= LIFT_TIME; t += 0.01) {
      const h = holdLift(t);
      expect(h).toBeGreaterThanOrEqual(prev);
      prev = h;
    }
    expect(holdLift(LIFT_TIME)).toBe(LIFT_PX);
    expect(holdLift(5)).toBe(LIFT_PX);
  });

  it('a queda da altura cheia dura 200 a 300 ms e acelera (gravidade)', () => {
    const T = fallTime(LIFT_PX);
    expect(T).toBe(FALL_TIME);
    expect(T).toBeGreaterThanOrEqual(0.2);
    expect(T).toBeLessThanOrEqual(0.3);
    expect(dropLift(0, LIFT_PX)).toBe(LIFT_PX);
    // primeira metade cai menos que a segunda
    const half = LIFT_PX - dropLift(T / 2, LIFT_PX);
    expect(half).toBeLessThan(LIFT_PX / 2);
    let prev = LIFT_PX;
    for (let t = 0; t < T; t += 0.01) {
      const h = dropLift(t, LIFT_PX);
      expect(h).toBeLessThanOrEqual(prev);
      prev = h;
    }
    expect(dropLift(T, LIFT_PX)).toBe(0);
    expect(dropLift(T + 1, LIFT_PX)).toBe(0);
  });

  it('cai esticado, pousa achatado, estica de volta e fica normal', () => {
    const T = fallTime(LIFT_PX);
    expect(dropSquash(0.01, LIFT_PX)).toBe(-1);
    expect(dropSquash(T + 0.01, LIFT_PX)).toBe(1);
    expect(dropSquash(T + SQUASH_TIME + 0.01, LIFT_PX)).toBe(-1);
    expect(dropSquash(T + SQUASH_TIME + REBOUND_TIME + 0.001, LIFT_PX)).toBe(0);
    expect(dropTotal(LIFT_PX)).toBeCloseTo(T + SQUASH_TIME + REBOUND_TIME);
  });

  it('de mais baixo cai mais rápido; do chão não cai', () => {
    expect(fallTime(LIFT_PX / 4)).toBeLessThan(fallTime(LIFT_PX));
    expect(fallTime(0)).toBe(0);
    expect(dropLift(0, 0)).toBe(0);
    expect(dropSquash(0, 0)).toBe(1); // tocou o chão na hora: já pousa
  });
});

/** sorteio previsível para os testes */
function seq(): () => number {
  let s = 7;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe('poeirinha do pouso', () => {
  it('nasce com 6 a 10 grãos, abre para os lados, sobe um pouco e some em ~0,45 s', () => {
    const pool = new DustPool(40);
    pool.burst(100, 200, 8, seq());
    expect(pool.count).toBe(8);
    const alive = pool.items.filter((p) => p.alive);
    expect(alive.some((p) => p.vx < 0)).toBe(true);
    expect(alive.some((p) => p.vx > 0)).toBe(true);
    expect(alive.some((p) => p.tone === 0)).toBe(true);
    expect(alive.some((p) => p.tone === 1)).toBe(true);
    for (let i = 0; i < 6; i++) pool.step(1 / 60);
    for (const p of alive) expect(p.y).toBeLessThan(200);
    const left = Math.min(...alive.map((p) => p.x));
    const right = Math.max(...alive.map((p) => p.x));
    expect(right - left).toBeGreaterThan(6);
    for (let t = 0; t < DUST_LIFE - 0.12; t += 1 / 60) pool.step(1 / 60);
    expect(pool.count).toBeGreaterThan(0);
    for (let t = 0; t < 0.2; t += 1 / 60) pool.step(1 / 60);
    expect(pool.count).toBe(0);
  });

  it('o número de grãos fica entre 6 e 10', () => {
    const pool = new DustPool(40);
    pool.burst(0, 0, 2, seq());
    expect(pool.count).toBe(DUST_MIN);
    pool.clear();
    pool.burst(0, 0, 50, seq());
    expect(pool.count).toBe(DUST_MAX);
  });

  it('nunca passa do teto e reaproveita os mesmos objetos', () => {
    const pool = new DustPool(24);
    const before = [...pool.items];
    const rand = seq();
    for (let i = 0; i < 20; i++) {
      pool.burst(i * 10, 50, 10, rand);
      pool.step(0.02);
      expect(pool.count).toBeLessThanOrEqual(24);
    }
    expect(pool.items.length).toBe(24);
    pool.items.forEach((p, i) => expect(p).toBe(before[i]));
    // o pouso mais novo sempre aparece inteiro
    expect(pool.items.filter((p) => p.alive && p.life < 0.03).length).toBe(10);
  });
});
