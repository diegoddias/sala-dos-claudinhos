// A sala em paisagem (como sempre foi) e em retrato (monitor em pé): escolha, móveis dentro da tela e caminhos.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CELL, CELL_H, computeLayout, orientationOf, portraitGrid, propBoxes, PORTRAIT_MIN_W, type Box, type Layout } from '../web/src/room.ts';
import { centered, clampGeo, restoreGeo, serializeGeo } from '../web/src/ui/geometry.ts';

const inside = (l: Layout) => propBoxes(l).filter((b) => b.x < 0 || b.y < 0 || b.x + b.w > l.W || b.y + b.h > l.H).map((b) => b.name);
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('qual sala montar', () => {
  it('em pé (altura > 1,15 × largura) é retrato; o resto é paisagem', () => {
    expect(orientationOf(1068, 1840)).toBe('retrato');
    expect(orientationOf(1080, 1920)).toBe('retrato');
    expect(orientationOf(375, 812)).toBe('retrato');
    expect(orientationOf(1000, 1150)).toBe('paisagem'); // 1,15 exato ainda é paisagem
    expect(orientationOf(1000, 1160)).toBe('retrato');
    expect(orientationOf(1280, 720)).toBe('paisagem');
    expect(orientationOf(1000, 1000)).toBe('paisagem');
    expect(computeLayout(1068, 1840, 12).orientation).toBe('retrato');
    expect(computeLayout(1280, 720, 12).orientation).toBe('paisagem');
  });

  it('paisagem continua exatamente como antes', () => {
    const before = JSON.parse(readFileSync(new URL('./fixtures/layout-paisagem.json', import.meta.url), 'utf8')) as Record<string, Record<string, unknown>>;
    for (const [key, old] of Object.entries(before)) {
      const [w, h, n] = key.split('x').map(Number);
      const l = computeLayout(w, h, n);
      const { grid, ...rest } = l;
      for (const [field, value] of Object.entries(old)) {
        const now = field === 'grid' ? createHash('sha1').update(grid.blocked).digest('hex') : (rest as Record<string, unknown>)[field];
        expect(now, `${key}.${field}`).toEqual(value);
      }
    }
  });
});

const PORTRAITS: Array<[number, number, number]> = [
  [1068, 1840, 12],
  [1080, 1920, 12],
  [1080, 1920, 30],
  [1068, 1840, 6],
  [1080, 1350, 12],
  [768, 1024, 12],
  [1125, 2436, 12], // celular com dpr 3
  [375, 812, 6], // celular com dpr 1
];

describe('retrato', () => {
  it.each(PORTRAITS)('%ix%i com %i mesas: todos os móveis inteiros dentro da tela', (w, h, n) => {
    const l = computeLayout(w, h, n);
    expect(l.orientation).toBe('retrato');
    expect(inside(l)).toEqual([]);
    // no retrato a última fileira é completada: pode haver mesas a mais, nunca a menos
    expect(l.desks.length).toBeGreaterThanOrEqual(n);
  });

  it.each(PORTRAITS)('%ix%i com %i mesas: mesas não se cobrem nem cobrem a parede ou a copa', (w, h, n) => {
    const l = computeLayout(w, h, n);
    const boxes = propBoxes(l);
    const desks = boxes.filter((b) => b.name.startsWith('mesa'));
    const others = boxes.filter((b) => !b.name.startsWith('mesa'));
    for (const d of desks) {
      expect(d.y, d.name).toBeGreaterThanOrEqual(l.wallH);
      for (const o of others) expect(overlap(d, o), `${d.name} × ${o.name}`).toBe(false);
    }
    // móveis da parede não se cobrem
    const wall = others.filter((b) => b.y + b.h <= l.wallH + 8 && b.name !== 'porta');
    for (let i = 0; i < wall.length; i++) for (let j = i + 1; j < wall.length; j++) expect(overlap(wall[i], wall[j]), `${wall[i].name} × ${wall[j].name}`).toBe(false);
  });

  it.each([
    [1068, 1840, 12, 72],
    [1080, 1920, 12, 72],
    [375, 812, 6, 112], // no celular a barra quebra em duas linhas
    [1125, 2436, 12, 336],
  ])('%ix%i com %i mesas: a copa fica acima da barra de controles (%i px)', (w, h, n, reserve) => {
    const l = computeLayout(w, h, n, reserve);
    const limit = l.H - Math.ceil(reserve / l.scale);
    expect(inside(l)).toEqual([]);
    for (const b of propBoxes(l)) expect(b.y + b.h, b.name).toBeLessThanOrEqual(limit + 2);
  });

  it('no monitor em pé, a parede tem tudo e a copa existe', () => {
    for (const [w, h] of [[1068, 1840], [1080, 1920]]) {
      const l = computeLayout(w, h, 12);
      for (const k of ['plaque', 'ponto', 'window', 'board', 'frame', 'clock', 'shelf', 'coffee', 'sofa', 'rug', 'plant', 'lounge'] as const) {
        expect(l[k], `${w}x${h} ${k}`).not.toBeNull();
      }
      // mais fileiras que colunas
      const rows = new Set(l.desks.map((d) => d.top)).size;
      expect(rows).toBeGreaterThan(Math.ceil(12 / 4) - 1);
      expect(Math.ceil(12 / rows)).toBeLessThanOrEqual(4);
      // a copa fica embaixo, abaixo da última mesa
      expect(l.lounge!.y).toBeGreaterThan(Math.max(...l.desks.map((d) => d.top + 41)));
    }
  });

  it('escala confortável: o mundo tem pelo menos a largura mínima e os bonecos não ficam enormes', () => {
    for (const [w, h] of [[1068, 1840], [1080, 1920], [1125, 2436]]) {
      const l = computeLayout(w, h, 12);
      expect(l.W).toBeGreaterThanOrEqual(PORTRAIT_MIN_W);
      expect(l.scale).toBeLessThanOrEqual(4);
    }
  });

  it('cada cantinho de folga é alcançável a partir da porta', () => {
    for (const [w, h, n] of PORTRAITS) {
      const l = computeLayout(w, h, n);
      const g = l.grid;
      // inundação a partir da célula livre logo abaixo da porta
      const seen = new Uint8Array(g.cols * g.rows);
      const start = [Math.floor(l.door.x / CELL), Math.floor((l.door.y + 4) / CELL)];
      expect(g.free(start[0], start[1]), `${w}x${h} porta`).toBe(true);
      const queue = [start];
      seen[start[1] * g.cols + start[0]] = 1;
      while (queue.length) {
        const [c, r] = queue.pop()!;
        for (const [nc, nr] of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]) {
          if (!g.free(nc, nr) || seen[nr * g.cols + nc]) continue;
          seen[nr * g.cols + nc] = 1;
          queue.push([nc, nr]);
        }
      }
      for (const s of l.spots) {
        const c0 = Math.floor(s.x / CELL);
        const r0 = Math.floor(s.y / CELL);
        let ok = false;
        for (let dr = -2; dr <= 2 && !ok; dr++) for (let dc = -2; dc <= 2 && !ok; dc++) ok = !!seen[(r0 + dr) * g.cols + c0 + dc] && g.free(c0 + dc, r0 + dr);
        expect(ok, `${w}x${h} ${s.kind} (${s.x},${s.y})`).toBe(true);
      }
    }
  });

  it('a copa tem chão livre para quem está de folga andar', () => {
    const l = computeLayout(1068, 1840, 12);
    let seed = 7;
    const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 20; i++) {
      const p = l.grid.randomFreeIn(rand, l.lounge!);
      expect(p).not.toBeNull();
      expect(p!.y).toBeGreaterThanOrEqual(l.lounge!.y);
    }
  });
});

// barra de controles no retrato, em px de tela, como o CSS a põe: à direita embaixo; no celular, largura toda
// e em duas linhas. Devolve a caixa e a faixa reservada (main.ts: altura da barra + 8).
function portraitBar(w: number, h: number, dpr = 1): { bar: Box; reserve: number } {
  const cssW = w / dpr;
  const bar = cssW <= 640 ? { x: 4 * dpr, y: h - 116 * dpr, w: w - 8 * dpr, h: 112 * dpr } : { x: w - 560, y: h - 76, w: 552, h: 72 };
  return { bar, reserve: h - bar.y + 8 * dpr };
}

const COZY: Array<[number, number, number, number]> = [
  [1068, 1840, 12, 1],
  [1068, 1840, 7, 1],
  [1068, 1840, 6, 1],
  [1068, 1840, 18, 1],
  [1080, 1920, 12, 1],
  [1080, 1920, 6, 1],
  [1080, 1920, 30, 1],
  [900, 1600, 12, 1],
  [900, 1600, 6, 1],
  [375, 812, 6, 1], // celular
  [1125, 2436, 6, 3], // celular com dpr 3
  [1125, 2436, 12, 3],
];

const cozy = (w: number, h: number, n: number, dpr: number) => {
  const { bar, reserve } = portraitBar(w, h, dpr);
  return computeLayout(w, h, n, reserve, bar);
};

/** Maior faixa horizontal do chão (da parede ao topo da barra) sem nenhum móvel. */
function largestEmptyBand(l: Layout): number {
  const floorEnd = l.controls ? l.controls.y : l.H;
  const spans = propBoxes(l)
    .map((b) => [Math.max(l.wallH, b.y), Math.min(floorEnd, b.y + b.h)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let reach = l.wallH;
  let worst = 0;
  for (const [a, b] of spans) {
    worst = Math.max(worst, a - reach);
    reach = Math.max(reach, b);
  }
  return Math.max(worst, floorEnd - reach);
}

describe('retrato aconchegante: chão preenchido, mesas equilibradas e copa grande', () => {
  it.each(COZY)('%ix%i com %i mesas (dpr %i): tudo dentro da tela e acima da barra', (w, h, n, dpr) => {
    const l = cozy(w, h, n, dpr);
    expect(l.orientation).toBe('retrato');
    expect(inside(l)).toEqual([]);
    const c = l.controls!;
    expect(c).not.toBeNull();
    for (const b of propBoxes(l)) expect(b.y + b.h, b.name).toBeLessThanOrEqual(c.y);
  });

  it.each(COZY)('%ix%i com %i mesas (dpr %i): nenhum móvel cobre mesa nem outro móvel', (w, h, n, dpr) => {
    const l = cozy(w, h, n, dpr);
    // tapete e capacho são de chão: os móveis ficam em cima deles
    const solid = propBoxes(l).filter((b) => b.name !== 'tapete' && b.name !== 'capacho');
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) {
        const [a, b] = [solid[i], solid[j]];
        if (a.y + a.h <= l.wallH + 8 && b.y + b.h <= l.wallH + 8) continue; // a parede tem teste próprio
        expect(overlap(a, b), `${a.name} × ${b.name}`).toBe(false);
      }
    }
    const desks = propBoxes(l).filter((b) => b.name.startsWith('mesa'));
    const capacho = propBoxes(l).find((b) => b.name === 'capacho');
    if (capacho) for (const d of desks) expect(overlap(d, capacho), d.name).toBe(false);
  });

  it.each(COZY)('%ix%i com %i mesas (dpr %i): nenhum vão vazio maior que uma fileira e meia', (w, h, n, dpr) => {
    const l = cozy(w, h, n, dpr);
    expect(largestEmptyBand(l)).toBeLessThanOrEqual(1.5 * CELL_H);
  });

  it.each(COZY)('%ix%i com %i mesas (dpr %i): fileiras equilibradas', (w, h, n, dpr) => {
    const l = cozy(w, h, n, dpr);
    expect(l.desks.length).toBeGreaterThanOrEqual(n);
    const perRow = new Map<number, number>();
    for (const d of l.desks) perRow.set(d.top, (perRow.get(d.top) ?? 0) + 1);
    const counts = [...perRow.entries()].sort((a, b) => a[0] - b[0]).map(([, k]) => k);
    const cols = Math.max(...counts);
    // a última fileira nunca tem menos da metade das colunas
    expect(counts[counts.length - 1], counts.join('+')).toBeGreaterThanOrEqual(Math.ceil(cols / 2));
    // no monitor em pé, fileiras de 4
    if (l.W >= 4 * 48 + 12) expect(cols).toBe(4);
  });

  it('7 mesas viram duas fileiras de 4; 12 viram três de 4', () => {
    expect(portraitGrid(267, 7)).toEqual({ cols: 4, rows: 2, total: 8 });
    expect(portraitGrid(267, 12)).toEqual({ cols: 4, rows: 3, total: 12 });
    expect(portraitGrid(187, 6)).toEqual({ cols: 3, rows: 2, total: 6 });
    const l = cozy(1068, 1840, 7, 1);
    expect(l.desks.length).toBe(8);
  });

  it.each(COZY)('%ix%i com %i mesas (dpr %i): cantinhos de folga alcançáveis e fora da barra', (w, h, n, dpr) => {
    const l = cozy(w, h, n, dpr);
    const g = l.grid;
    const c = l.controls!;
    const seen = new Uint8Array(g.cols * g.rows);
    const start = [Math.floor(l.door.x / CELL), Math.floor((l.door.y + 4) / CELL)];
    expect(g.free(start[0], start[1])).toBe(true);
    const queue = [start];
    seen[start[1] * g.cols + start[0]] = 1;
    while (queue.length) {
      const [cc, r] = queue.pop()!;
      for (const [nc, nr] of [[cc + 1, r], [cc - 1, r], [cc, r + 1], [cc, r - 1]]) {
        if (!g.free(nc, nr) || seen[nr * g.cols + nc]) continue;
        seen[nr * g.cols + nc] = 1;
        queue.push([nc, nr]);
      }
    }
    for (const s of l.spots) {
      const under = s.x > c.x - 9 && s.x < c.x + c.w + 9 && s.y >= c.y;
      expect(under, `${s.kind} (${s.x},${s.y}) embaixo da barra`).toBe(false);
      const c0 = Math.floor(s.x / CELL);
      const r0 = Math.floor(s.y / CELL);
      let ok = false;
      for (let dr = -2; dr <= 2 && !ok; dr++) for (let dc = -2; dc <= 2 && !ok; dc++) ok = !!seen[(r0 + dr) * g.cols + c0 + dc] && g.free(c0 + dc, r0 + dr);
      expect(ok, `${s.kind} (${s.x},${s.y})`).toBe(true);
    }
    // a mesa de cada um também se alcança (sentar e ficar de pé na frente)
    for (const d of l.desks) {
      const r = Math.floor(d.front.y / CELL);
      const cc = Math.floor(d.front.x / CELL);
      expect(!!seen[r * g.cols + cc], `frente da mesa ${d.index}`).toBe(true);
    }
  });

  it('no monitor em pé, a copa tem sofá, mesinha, poltrona, duas plantas e o capacho; a impressora fica perto das mesas', () => {
    for (const [w, h] of [[1068, 1840], [1080, 1920], [900, 1600]]) {
      const l = cozy(w, h, 12, 1);
      for (const k of ['sofa', 'rug', 'table', 'armchair', 'plant', 'smallPlant', 'mat', 'printer'] as const) expect(l[k], `${w}x${h} ${k}`).not.toBeNull();
      expect(l.rug!.w).toBeGreaterThan(70);
      expect(l.lounge!.h).toBeGreaterThan(92);
      // quem está de folga senta no sofá ou na poltrona e fica perto da mesinha
      const seats = l.spots.filter((s) => s.kind === 'sofa');
      expect(seats.length).toBe(4);
      const a = l.armchair!;
      expect(seats.some((s) => s.x > a.x && s.x < a.x + 22 && s.y > a.y && s.y < a.y + 24 && s.facing === 1)).toBe(true); // a poltrona
      const t = l.table!;
      expect(l.spots.some((s) => s.kind === 'cafe' && Math.abs(s.x - (t.x + 15)) < 30 && Math.abs(s.y - (t.y + 6)) < 20)).toBe(true);
      // impressora ao lado da primeira fileira, sem encostar nas mesas
      const firstRow = Math.min(...l.desks.map((d) => d.top));
      expect(l.printer!.y).toBeGreaterThanOrEqual(firstRow);
      expect(l.printer!.y).toBeLessThan(firstRow + CELL_H);
      expect(l.spots.some((s) => s.kind === 'impressora')).toBe(true);
    }
  });

  it('a copa tem chão livre de verdade para andar', () => {
    const l = cozy(1068, 1840, 12, 1);
    let seed = 3;
    const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 30; i++) expect(l.grid.randomFreeIn(rand, l.lounge!), `${i}`).not.toBeNull();
  });
});

// barra de controles no canto de baixo à direita, como o CSS a põe na paisagem (px de tela, já com a folga)
const barOf = (w: number, h: number) => ({ x: w - 540, y: h - 64, w: 536, h: 60 });

describe('paisagem: mesas espalhadas e a barra de controles', () => {
  const LANDSCAPES: Array<[number, number, number]> = [
    [1280, 720, 6],
    [1024, 768, 7],
    [1920, 1080, 12],
    [1366, 768, 18],
    [2560, 1440, 30],
  ];

  it.each(LANDSCAPES)('%ix%i com %i mesas: as mesas ocupam o chão sem se cobrirem e ficam acima da barra', (w, h, n) => {
    const bar = barOf(w, h);
    const l = computeLayout(w, h, n, h - bar.y + 8, bar);
    expect(inside(l)).toEqual([]);
    const desks = propBoxes(l).filter((b) => b.name.startsWith('mesa'));
    expect(desks.length).toBe(n);
    for (let i = 0; i < desks.length; i++) for (let j = i + 1; j < desks.length; j++) expect(overlap(desks[i], desks[j]), `${desks[i].name} × ${desks[j].name}`).toBe(false);
    const rows = [...new Set(l.desks.map((d) => d.top))].sort((a, b) => a - b);
    const barTop = Math.floor(bar.y / l.scale);
    // quem fica de pé na frente da última fileira (dúvida) não entra embaixo da barra
    if (rows.length * CELL_H <= barTop - l.wallH) expect(Math.max(...l.desks.map((d) => d.front.y))).toBeLessThan(barTop);
    // o bloco de mesas desce pelo chão: o espaço livre embaixo não passa muito do que sobra em cima
    const above = rows[0] - l.wallH;
    const below = barTop - (rows[rows.length - 1] + CELL_H);
    expect(below - above, `${w}x${h}`).toBeLessThanOrEqual(CELL_H);
  });

  it.each(LANDSCAPES)('%ix%i com %i mesas: ninguém anda nem para embaixo da barra', (w, h, n) => {
    const bar = barOf(w, h);
    const l = computeLayout(w, h, n, h - bar.y + 8, bar);
    expect(l.controls).not.toBeNull();
    const c = l.controls!;
    const g = l.grid;
    for (let r = Math.floor(c.y / CELL); r < g.rows; r++) {
      for (let col = Math.floor(c.x / CELL); col <= Math.floor((c.x + c.w - 1) / CELL); col++) expect(g.free(col, r), `${col},${r}`).toBe(false);
    }
    let seed = 11;
    const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 200; i++) {
      const p = g.randomFree(rand, l.wallH + 10);
      const under = p.x > c.x - 9 && p.x < c.x + c.w + 9 && p.y >= c.y;
      expect(under, `(${p.x},${p.y})`).toBe(false);
    }
  });

  it('no retrato a barra também é bloqueada', () => {
    const [w, h] = [1068, 1840];
    const bar = { x: 8, y: h - 76, w: w - 16, h: 72 };
    const l = computeLayout(w, h, 12, 80, bar);
    const c = l.controls!;
    expect(l.grid.free(Math.floor((c.x + c.w / 2) / CELL), Math.floor((c.y + 2) / CELL))).toBe(false);
  });

  it('sem a barra, a grade não ganha bloqueio extra', () => {
    expect(computeLayout(1280, 720, 6).controls).toBeNull();
  });
});

describe('janela do crachá numa tela em pé', () => {
  it('a posição guardada numa tela deitada é ajustada para caber em pé', () => {
    const saved = serializeGeo({ x: 1500, y: 300, w: 1100, h: 800 });
    const vp = { w: 1068, h: 1840 };
    const g = restoreGeo(saved, vp);
    expect(g.w).toBeLessThanOrEqual(Math.floor(1068 * 0.92));
    expect(g.x + 160).toBeLessThanOrEqual(vp.w);
    expect(clampGeo(g, vp)).toEqual(g);
    // ao reabrir, a janela volta inteira para dentro da tela
    expect(g.x).toBeGreaterThanOrEqual(0);
    expect(g.x + g.w).toBeLessThanOrEqual(vp.w);
    expect(g.y + g.h).toBeLessThanOrEqual(vp.h);
    const c = centered(vp);
    expect(c.w).toBe(720);
    expect(c.x).toBe(174);
  });
});
