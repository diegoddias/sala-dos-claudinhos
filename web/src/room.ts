// A sala: medidas, móveis, fundo estático (pré-renderizado), luz do dia e a grade por onde se anda.

import { P } from './palette.ts';
import { drawText, measure } from './font.ts';
import { claudinho } from './sprites.ts';
import { drawTelaoFrame } from './telao.ts';
import { isNight, type DayPhase } from './rotina.ts';
import { DECOR_SIZE, drawArmchair, drawCoffeeTable, drawPrinter, drawRunner, drawSmallPlant } from './decor.ts';

export interface Pt {
  x: number;
  y: number;
}

export interface Desk {
  index: number;
  cx: number;
  top: number; // topo da célula
  seat: Pt; // onde os pés ficam sentado
  front: Pt; // onde fica de pé, na frente da mesa (dúvida)
  baseline: number; // y usado na ordenação de desenho
  /** enfeite da mesa, escolhido pelo índice */
  decor: number;
}

export interface Spot extends Pt {
  kind: 'cafe' | 'agua' | 'planta' | 'janela' | 'quadro' | 'estante' | 'sofa' | 'porta' | 'impressora';
  facing: -1 | 0 | 1;
  back?: boolean;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Orientation = 'paisagem' | 'retrato';

export interface Layout {
  /** paisagem: a sala de sempre; retrato: parede de duas faixas, mais fileiras e copa embaixo */
  orientation: Orientation;
  scale: number;
  W: number;
  H: number;
  wallH: number;
  desks: Desk[];
  spots: Spot[];
  door: Pt;
  ponto: { x: number; y: number; w: number; h: number } | null;
  plaque: { x: number; y: number } | null;
  clock: Pt | null;
  window: { x: number; y: number; w: number; h: number } | null;
  frame: Pt | null;
  /** móveis de pé: x da esquerda e a linha do chão onde apoiam */
  shelf: { x: number; base: number } | null;
  coffee: { x: number; base: number } | null;
  board: Pt | null;
  /** sofá (x, y como em drawSofa), tapete e planta grande */
  sofa: Pt | null;
  rug: Box | null;
  plant: Pt | null;
  /** retrato: mesinha de centro, poltrona, impressora e plantinha (canto de cima à esquerda) e o tapetinho da porta */
  table: Pt | null;
  armchair: Pt | null;
  printer: Pt | null;
  smallPlant: Pt | null;
  mat: Box | null;
  /** copa (retrato): onde quem está de folga prefere andar */
  lounge: Box | null;
  /** barra de controles, em px do mundo: ninguém anda nem para embaixo dela */
  controls: Box | null;
  /** telão do consumo na parede (limites do plano e contexto); null quando não cabe */
  telao: Box | null;
  grid: Grid;
}

export const TITLE = 'SALA DOS CLAUDINHOS';

const WALL_H = 58;
export const CELL_W = 48;
export const CELL_H = 48;
const LOUNGE_W = 74;
/** Telão do consumo: largura mínima e máxima (px do mundo). */
export const TELAO_MIN_W = 30;
const TELAO_MAX_W = 60;
export const PONTO_W = 74;
const PONTO_H = 41;

function fits(W: number, H: number, n: number): { cols: number; rows: number; x0: number; lounge: boolean } | null {
  const lounge = W >= 250;
  const x0 = lounge ? LOUNGE_W + 6 : 8;
  const cols = Math.floor((W - x0 - 6) / CELL_W);
  const rows = Math.floor((H - WALL_H - 14 - 8) / CELL_H);
  if (cols < 1 || rows < 1 || cols * rows < n) return null;
  return { cols, rows, x0, lounge };
}

/** Tela em pé (altura bem maior que a largura): a sala é montada em retrato. */
export const PORTRAIT_RATIO = 1.15;

export function orientationOf(devW: number, devH: number): Orientation {
  return devW > 0 && devH / devW > PORTRAIT_RATIO ? 'retrato' : 'paisagem';
}

/** Barra de controles (px de tela) convertida para o mundo, presa dentro da sala. */
function controlsBox(controls: Box | null | undefined, scale: number, W: number, H: number): Box | null {
  if (!controls || controls.w <= 0 || controls.h <= 0) return null;
  const x = Math.max(0, Math.floor(controls.x / scale));
  const y = Math.max(0, Math.floor(controls.y / scale));
  const x1 = Math.min(W, Math.ceil((controls.x + controls.w) / scale));
  const y1 = Math.min(H, Math.ceil((controls.y + controls.h) / scale));
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}

/**
 * Escolhe a maior escala inteira em que todas as mesas cabem e espalha as mesas pelo chão livre.
 * `bottomReserve` (px de tela) é a faixa de baixo coberta pela barra de controles: as mesas (e a copa,
 * no retrato) ficam acima dela. `controls` (px de tela) é a caixa da barra: a grade de caminhada a
 * bloqueia, para nenhum claudinho andar ou parar embaixo dela.
 */
export function computeLayout(devW: number, devH: number, nDesks: number, bottomReserve = 0, controls: Box | null = null): Layout {
  if (orientationOf(devW, devH) === 'retrato') return computePortraitLayout(devW, devH, nDesks, bottomReserve, controls);
  let scale = 2;
  for (let s = 7; s >= 2; s--) {
    if (fits(Math.floor(devW / s), Math.floor(devH / s), nDesks)) {
      scale = s;
      break;
    }
  }
  const W = Math.ceil(devW / scale);
  const H = Math.ceil(devH / scale);
  const f = fits(W, H, nDesks) ?? { cols: Math.max(1, Math.floor((W - 14) / CELL_W)), rows: 99, x0: 8, lounge: W >= 250 };
  const used = Math.ceil(nDesks / f.cols);
  const cols = Math.min(f.cols, nDesks);
  const areaW = W - f.x0 - 6;
  // o chão livre vai da parede até a barra de controles (ou o rodapé, se a barra for mais baixa)
  const reserve = Math.min(Math.ceil(bottomReserve / scale), Math.floor(H / 3));
  const areaTop = WALL_H + 6;
  const areaH = H - Math.max(14, reserve) - areaTop;
  // mesas espalhadas: folga entre colunas e entre fileiras, até um limite para não virarem ilhas
  const stepX = Math.max(CELL_W, Math.min(CELL_W + 16, Math.floor(areaW / cols)));
  const stepY = Math.max(CELL_H, Math.min(CELL_H + 20, Math.floor(areaH / used)));
  const gridW = (cols - 1) * stepX + CELL_W;
  const blockH = (used - 1) * stepY + CELL_H;
  const left = f.x0 + Math.max(0, Math.floor((areaW - gridW) / 2));
  const topY = areaTop + Math.max(0, Math.floor((areaH - blockH) / 2));

  const desks: Desk[] = [];
  for (let i = 0; i < nDesks; i++) {
    const r = Math.floor(i / f.cols);
    const c = i % f.cols;
    // fileiras alternadas ficam meio passo para o lado: a sala parece menos planilha
    const stagger = used > 1 && r % 2 === 1 && gridW + stepX / 2 <= areaW ? Math.floor(stepX / 4) : 0;
    const cx = left + c * stepX + CELL_W / 2 + stagger;
    const top = topY + r * stepY;
    desks.push({ index: i, cx, top, seat: { x: cx, y: top + 22 }, front: { x: cx, y: top + 41 }, baseline: top + 33, decor: (i * 5 + 3) % 6 });
  }

  // parede: o quadro de ponto e a porta ficam à direita; o resto entra da esquerda enquanto houver espaço
  const doorW = 22;
  const door = { x: W - 10 - doorW / 2, y: WALL_H + 5 };
  const spots: Spot[] = [];
  const pontoX = W - doorW - 18 - PONTO_W;
  const ponto = pontoX >= 6 ? { x: pontoX, y: 8, w: PONTO_W, h: PONTO_H } : null;
  const room = ponto ? ponto.x - 6 : W - doorW - 20;
  let cursor = 6;
  const take = (w: number) => {
    if (cursor + w > room) return null;
    const x = cursor;
    cursor += w + 8;
    return x;
  };
  const plaqueW = measure(TITLE) + 12;
  const plaque = room - 6 >= plaqueW + 60 ? { x: 6, y: 4 } : null;
  const shelfX = f.lounge ? take(24) : null;
  if (shelfX !== null) spots.push({ kind: 'estante', x: shelfX + 12, y: WALL_H + 6, facing: 0, back: true });
  const coffeeX = take(30);
  if (coffeeX !== null) {
    spots.push({ kind: 'cafe', x: coffeeX + 10, y: WALL_H + 9, facing: 0, back: true });
    spots.push({ kind: 'agua', x: coffeeX + 25, y: WALL_H + 9, facing: 0, back: true });
  }
  if (plaque) cursor = Math.max(cursor, plaqueW + 14);
  const winX = take(60);
  const win = winX !== null ? { x: winX, y: 12, w: 60, h: 30 } : null;
  if (win) spots.push({ kind: 'janela', x: win.x + 30, y: WALL_H + 6, facing: 0, back: true });
  const boardX = take(46);
  if (boardX !== null) spots.push({ kind: 'quadro', x: boardX + 23, y: WALL_H + 6, facing: 0, back: true });
  const frameX = take(20);
  const frame = frameX !== null ? { x: frameX, y: 14 } : null;
  const clockX = take(14);
  const clock = clockX !== null ? { x: clockX + 7, y: 22 } : null;
  // telão do consumo: embaixo da placa, à direita do café (canto vazio da parede); sem placa, no fim da fila
  let telao: Box | null = null;
  if (plaque && coffeeX !== null) {
    const tx = coffeeX + 36;
    const right = plaque.x + plaqueW - 2;
    if (right - tx >= TELAO_MIN_W) telao = { x: tx, y: 24, w: Math.min(TELAO_MAX_W, right - tx), h: 20 };
  } else {
    const tx = take(56);
    if (tx !== null) telao = { x: tx, y: 16, w: 56, h: 20 };
  }

  if (f.lounge) {
    spots.push({ kind: 'planta', x: 18, y: H - 52, facing: -1 });
    const sofaY = H - 14;
    for (const dx of [14, 35, 56]) spots.push({ kind: 'sofa', x: dx, y: sofaY - 6, facing: 0 });
  }
  spots.push({ kind: 'porta', x: door.x, y: door.y, facing: 0 });

  const layout: Layout = {
    orientation: 'paisagem',
    scale,
    W,
    H,
    wallH: WALL_H,
    desks,
    spots,
    door,
    ponto,
    plaque,
    clock,
    window: win,
    frame,
    shelf: shelfX !== null ? { x: shelfX, base: WALL_H } : null,
    coffee: coffeeX !== null ? { x: coffeeX, base: WALL_H } : null,
    board: boardX !== null ? { x: boardX, y: 12 } : null,
    sofa: f.lounge ? { x: 4, y: H - 30 } : null,
    rug: f.lounge ? { x: 2, y: H - 44, w: 70, h: 40 } : null,
    plant: f.lounge ? { x: 4, y: H - 76 } : null,
    table: null,
    armchair: null,
    printer: null,
    smallPlant: null,
    mat: null,
    lounge: null,
    controls: controlsBox(controls, scale, W, H),
    telao,
    grid: null as unknown as Grid,
  };
  layout.grid = buildGrid(layout);
  return layout;
}

// ---------------------------------------------------------------------------
// Grade de caminhada (células de 4 px) com busca em largura.

export const CELL = 4;

export class Grid {
  cols: number;
  rows: number;
  blocked: Uint8Array;
  constructor(W: number, H: number) {
    this.cols = Math.ceil(W / CELL);
    this.rows = Math.ceil(H / CELL);
    this.blocked = new Uint8Array(this.cols * this.rows);
  }
  block(x: number, y: number, w: number, h: number): void {
    const c0 = Math.max(0, Math.floor(x / CELL));
    const r0 = Math.max(0, Math.floor(y / CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((x + w - 1) / CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((y + h - 1) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.blocked[r * this.cols + c] = 1;
  }
  free(c: number, r: number): boolean {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows && !this.blocked[r * this.cols + c];
  }
  private nearestFree(c: number, r: number): [number, number] | null {
    if (this.free(c, r)) return [c, r];
    for (let d = 1; d < 12; d++) {
      for (let dr = -d; dr <= d; dr++) {
        for (let dc = -d; dc <= d; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
          if (this.free(c + dc, r + dr)) return [c + dc, r + dr];
        }
      }
    }
    return null;
  }
  /** Caminho em pontos do mundo; o último ponto é exatamente o destino. */
  path(from: Pt, to: Pt): Pt[] {
    const s = this.nearestFree(Math.floor(from.x / CELL), Math.floor(from.y / CELL));
    const g = this.nearestFree(Math.floor(to.x / CELL), Math.floor(to.y / CELL));
    if (!s || !g) return [to];
    const n = this.cols * this.rows;
    const prev = new Int32Array(n).fill(-1);
    const start = s[1] * this.cols + s[0];
    const goal = g[1] * this.cols + g[0];
    const queue = new Int32Array(n);
    let qh = 0;
    let qt = 0;
    queue[qt++] = start;
    prev[start] = start;
    while (qh < qt) {
      const cur = queue[qh++];
      if (cur === goal) break;
      const c = cur % this.cols;
      const r = (cur - c) / this.cols;
      const nb = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
      for (const [nc, nr] of nb) {
        if (!this.free(nc, nr)) continue;
        const k = nr * this.cols + nc;
        if (prev[k] !== -1) continue;
        prev[k] = cur;
        queue[qt++] = k;
      }
    }
    if (prev[goal] === -1) return [to];
    const cells: number[] = [];
    for (let k = goal; k !== start; k = prev[k]) cells.push(k);
    cells.reverse();
    // junta trechos retos: só guarda as quinas
    const pts: Pt[] = [];
    let lastDir = '';
    let lastPt: Pt | null = null;
    let pc = start % this.cols;
    let pr = (start - pc) / this.cols;
    for (const k of cells) {
      const c = k % this.cols;
      const r = (k - c) / this.cols;
      const dir = `${c - pc},${r - pr}`;
      if (dir !== lastDir && lastPt) pts.push(lastPt);
      lastDir = dir;
      lastPt = { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
      pc = c;
      pr = r;
    }
    pts.push(to);
    return pts;
  }
  /** Um ponto livre dentro de uma caixa (a copa, no retrato); null se não achar. */
  randomFreeIn(rand: () => number, box: Box): Pt | null {
    for (let i = 0; i < 80; i++) {
      const c = Math.floor((box.x + rand() * box.w) / CELL);
      const r = Math.floor((box.y + rand() * box.h) / CELL);
      if (this.free(c, r) && this.free(c + 1, r) && this.free(c - 1, r) && this.free(c, r + 1)) {
        return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
      }
    }
    return null;
  }
  randomFree(rand: () => number, minY: number): Pt {
    for (let i = 0; i < 200; i++) {
      const c = Math.floor(rand() * this.cols);
      const r = Math.floor(rand() * this.rows);
      if (r * CELL < minY) continue;
      if (this.free(c, r) && this.free(c + 1, r) && this.free(c - 1, r) && this.free(c, r + 1)) {
        return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
      }
    }
    return { x: this.cols * CELL * 0.5, y: this.rows * CELL * 0.8 };
  }
}

/** Meia largura de um claudinho: quem tem os pés a menos disso da barra já fica com o corpo embaixo dela. */
const BODY_HALF_W = 9;

/** Onde nenhum pé fica por causa da barra de controles (px do mundo): da altura dela até o rodapé. */
export function faixaDaBarra(l: Layout): Box | null {
  const c = l.controls;
  return c ? { x: c.x - BODY_HALF_W, y: c.y, w: c.w + BODY_HALF_W * 2, h: l.H - c.y } : null;
}

/** Os pés neste ponto (px do mundo) ficam embaixo da barra de controles. */
export function sobABarra(l: Layout, p: Pt): boolean {
  const f = faixaDaBarra(l);
  return !!f && p.x >= f.x && p.x < f.x + f.w && p.y >= f.y && p.y < f.y + f.h;
}

/**
 * A barra abriu ou recolheu sem mudar a faixa de baixo: troca só a caixa dela (px de tela) e o chão
 * bloqueado, na mesma grade (quem guardou a grade, como a bolinha, já enxerga o chão novo). As mesas
 * ficam onde estão. Devolve se a caixa mudou.
 */
export function trocarBarra(l: Layout, controls: Box | null): boolean {
  const novo = controlsBox(controls, l.scale, l.W, l.H);
  const antes = l.controls;
  if (antes === novo || (antes && novo && antes.x === novo.x && antes.y === novo.y && antes.w === novo.w && antes.h === novo.h)) return false;
  l.controls = novo;
  l.grid.blocked.set(buildGrid(l).blocked);
  return true;
}

function buildGrid(l: Layout): Grid {
  const g = new Grid(l.W, l.H);
  g.block(0, 0, l.W, l.wallH + 2);
  g.block(0, l.H - 3, l.W, 3);
  g.block(0, 0, 3, l.H);
  g.block(l.W - 3, 0, 3, l.H);
  for (const d of l.desks) g.block(d.cx - 19, d.top + 21, 38, 13);
  // barra de controles: bloqueia os pés da altura dela até o rodapé (o corpo fica acima dos pés)
  const sob = faixaDaBarra(l);
  if (sob) g.block(sob.x, sob.y, sob.w, sob.h);
  if (l.orientation === 'paisagem') {
    if (l.sofa) {
      g.block(4, l.H - 30, 66, 18); // sofá
      g.block(4, l.wallH, 26, 12); // estante (base)
      g.block(4, l.H - 62, 18, 8); // vaso grande
    }
    return g;
  }
  // retrato: os móveis da copa ficam soltos no chão; bloqueia o corpo de cada um
  if (l.shelf) g.block(l.shelf.x, l.shelf.base - 28, 24, 32);
  if (l.coffee) g.block(l.coffee.x - 2, l.coffee.base - 28, 34, 34);
  if (l.plant) g.block(l.plant.x + 2, l.plant.y + 14, 14, 14);
  if (l.sofa) g.block(l.sofa.x, l.sofa.y, 66, 12);
  if (l.table) g.block(l.table.x, l.table.y + 4, DECOR_SIZE.mesinha.w, 7);
  if (l.armchair) g.block(l.armchair.x, l.armchair.y + 8, 8, 13); // encosto; o assento é onde se senta
  if (l.printer) g.block(l.printer.x, l.printer.y + 10, DECOR_SIZE.impressora.w, 12);
  if (l.smallPlant) g.block(l.smallPlant.x + 2, l.smallPlant.y + 9, 9, 8);
  return g;
}

// ---------------------------------------------------------------------------
// Retrato: parede com duas faixas de enfeites, mesas em mais fileiras e uma copa embaixo.

const WALL_H_P = 106;
const LOUNGE_H_P = 92;
/** Largura mínima do mundo em retrato: abaixo disso a parede não comporta o essencial. */
export const PORTRAIT_MIN_W = 230;
const PORTRAIT_MAX_COLS = 4;
const DOOR_W = 22;

function portraitFits(W: number, H: number, n: number, reserve: number): { cols: number; rows: number } | null {
  const cols = Math.min(PORTRAIT_MAX_COLS, Math.floor((W - 12) / CELL_W));
  const rows = Math.floor((H - reserve - WALL_H_P - 6 - LOUNGE_H_P) / CELL_H);
  if (cols < 1 || rows < 1 || cols * rows < n) return null;
  return { cols, rows };
}

/** A copa cresce com o chão que sobra, até este tanto. */
const LOUNGE_MAX_P = 150;
/** Folga desejada entre a parede, as fileiras e a copa; com mais chão que isso, a copa cresce primeiro. */
const GAP_P = 18;
/** Acima desta folga entre fileiras, a sala ganha mais uma fileira de mesas. */
const GAP_MAX_P = 40;
/** Passo horizontal máximo entre mesas: mais que isso elas viram ilhas. */
const STEP_X_MAX_P = 56;
/** Faixa à esquerda da primeira fileira reservada para a impressora. */
const PRINTER_ROOM = 28;
/** Largura máxima do tapete da copa. */
const RUG_MAX_W = 130;

/**
 * Grade de mesas do retrato: fileiras sempre cheias. O total sobe até completar a última fileira
 * (7 mesas viram 4 + 4), para a sala não ficar com uma fileira manca no meio.
 */
export function portraitGrid(W: number, n: number): { cols: number; rows: number; total: number } {
  const cols = Math.max(1, Math.min(PORTRAIT_MAX_COLS, Math.floor((W - 12) / CELL_W), Math.max(1, n)));
  const rows = Math.max(1, Math.ceil(n / cols));
  return { cols, rows, total: rows * cols };
}

export function computePortraitLayout(devW: number, devH: number, nDesks: number, bottomReserve = 0, controls: Box | null = null): Layout {
  // a maior escala em que o mundo fica largo o bastante para a parede e as mesas cabem
  let scale = 2;
  for (let s = 7; s >= 2; s--) {
    const W = Math.floor(devW / s);
    if (W >= PORTRAIT_MIN_W && portraitFits(W, Math.floor(devH / s), nDesks, Math.ceil(bottomReserve / s))) {
      scale = s;
      break;
    }
  }
  const W = Math.ceil(devW / scale);
  const H = Math.ceil(devH / scale);
  const wallH = WALL_H_P;
  // a barra de controles cobre o pé da tela: a copa fica logo acima (nunca mais que um terço da altura)
  const reserve = Math.min(Math.ceil(bottomReserve / scale), Math.floor(H / 3));
  const floorH = H - reserve;

  // ---- vertical: parede, fileiras com a mesma folga entre si, copa que cresce com o chão que sobra
  const grid = portraitGrid(W, nDesks);
  const { cols } = grid;
  const areaTop = wallH + 6;
  const avail = floorH - areaTop;
  const loungeOf = (rows: number) => Math.max(LOUNGE_H_P, Math.min(LOUNGE_MAX_P, avail - rows * CELL_H - (rows + 1) * GAP_P));
  const gapOf = (rows: number) => Math.max(0, Math.floor((avail - rows * CELL_H - loungeOf(rows)) / (rows + 1)));
  // tela muito alta para poucas mesas: mais uma fileira (vazia) em vez de um vão no meio do chão
  let rows = grid.rows;
  while (gapOf(rows) > GAP_MAX_P && gapOf(rows + 1) >= GAP_P) rows++;
  const total = rows * cols;
  const loungeH = loungeOf(rows);
  const gap = gapOf(rows);
  const stepY = CELL_H + gap;
  const topY = areaTop + gap;
  const loungeY = floorH - loungeH;

  // ---- horizontal: mesas espalhadas; fileiras ímpares meio passo para o lado; impressora à esquerda se couber
  let stagger = rows > 1;
  const widthOf = (sx: number) => (cols - 1) * sx + CELL_W + (stagger ? Math.floor(sx / 4) : 0);
  const widest = (room: number): number | null => {
    for (let sx = STEP_X_MAX_P; sx >= CELL_W; sx--) if (widthOf(sx) <= room) return sx;
    return null;
  };
  const withPrinter = widest(W - 12 - PRINTER_ROOM);
  let stepX = withPrinter ?? widest(W - 12);
  if (stepX === null) {
    stagger = false;
    stepX = widest(W - 12) ?? CELL_W;
  }
  const gridW = widthOf(stepX);
  const x0 = withPrinter !== null ? 6 + PRINTER_ROOM : 6;
  const left = x0 + Math.max(0, Math.floor((W - 6 - x0 - gridW) / 2));
  const desks: Desk[] = [];
  for (let i = 0; i < total; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const shift = stagger && r % 2 === 1 ? Math.floor(stepX / 4) : 0;
    const cx = left + c * stepX + CELL_W / 2 + shift;
    const top = topY + r * stepY;
    desks.push({ index: i, cx, top, seat: { x: cx, y: top + 22 }, front: { x: cx, y: top + 41 }, baseline: top + 33, decor: (i * 5 + 3) % 6 });
  }
  const printer = withPrinter !== null ? { x: 6, y: topY + 14 } : null;

  // parede: duas faixas. A porta fica embaixo à direita; cada enfeite entra na primeira faixa com espaço.
  const door = { x: W - 10 - DOOR_W / 2, y: wallH + 5 };
  const wallRows = [
    { y: 4, cursor: 6, limit: W - 6 },
    { y: 52, cursor: 6, limit: W - DOOR_W - 18 },
  ];
  const plaqueW = measure(TITLE) + 12;
  const plaque = plaqueW <= wallRows[0].limit - 6 ? { x: 6, y: 4 } : null;
  if (plaque) wallRows[0].cursor = 6 + plaqueW + 10;
  // quadro de ponto: à direita da faixa de cima; se não couber, à direita da de baixo
  let ponto: Layout['ponto'] = null;
  for (const r of wallRows) {
    const x = r.limit - PONTO_W;
    if (x >= r.cursor) {
      ponto = { x, y: r.y + 2, w: PONTO_W, h: PONTO_H };
      r.limit = x - 8;
      break;
    }
  }
  const place = (w: number): { x: number; y: number } | null => {
    for (const r of [wallRows[1], wallRows[0]]) {
      if (r.cursor + w <= r.limit) {
        const x = r.cursor;
        r.cursor += w + 8;
        return { x, y: r.y };
      }
    }
    return null;
  };
  // a janela ocupa 60 px de vidro mais as cortinas (6 de cada lado)
  const winP = place(72);
  const win = winP ? { x: winP.x + 6, y: winP.y + 6, w: 60, h: 30 } : null;
  const boardP = place(46);
  const board = boardP ? { x: boardP.x, y: boardP.y + 6 } : null;
  const frameP = place(20);
  const frame = frameP ? { x: frameP.x, y: frameP.y + 8 } : null;
  const clockP = place(14);
  const clock = clockP ? { x: clockP.x + 7, y: clockP.y + 20 } : null;
  // telão do consumo: no maior vão que sobrou numa das faixas (em pé, mais alto que largo)
  let telao: Box | null = null;
  {
    const spans = wallRows.map((r, i) => ({ r, i, w: r.limit - r.cursor })).sort((a, b) => b.w - a.w);
    const best = spans[0];
    if (best.w >= TELAO_MIN_W) {
      const w = Math.min(TELAO_MAX_W, best.w);
      const x = best.r.cursor + Math.floor((best.w - w) / 2);
      telao = best.i === 0 ? { x, y: 6, w, h: 40 } : { x, y: 54, w, h: 36 };
    }
  }
  // tapetinho na frente da porta
  const mat = { x: door.x - 15, y: wallH + 10, w: 30, h: 6 };

  // ---- copa: estante e café à esquerda, planta grande à direita; no meio, um tapete grande com sofá,
  // mesinha de centro e poltrona virada para ela; uma plantinha ao lado do sofá
  const base = loungeY + 40;
  const shelf = { x: 6, base };
  const coffee = W >= 110 ? { x: 40, base } : null;
  const plant = W >= 160 ? { x: W - 26, y: loungeY + 12 } : null;
  const rugL = coffee ? 78 : 34;
  const rugR = plant ? W - 30 : W - 6;
  const rugW = Math.min(RUG_MAX_W, rugR - rugL);
  const rug = rugW >= 70 ? { x: rugL + Math.floor((rugR - rugL - rugW) / 2), y: loungeY + 4, w: rugW, h: loungeH - 8 } : null;
  let sofa: Pt | null = null;
  let table: Pt | null = null;
  let armchair: Pt | null = null;
  let smallPlant: Pt | null = null;
  if (rug) {
    // grupo: poltrona (22) + mesinha (30) embaixo do sofá (66), centrado no tapete
    const withChair = rug.w >= 80;
    const groupW = withChair ? 74 : 66;
    const sx = rug.x + Math.floor((rug.w - groupW) / 2) + (withChair ? 8 : 0);
    // altura do grupo: do encosto do sofá (y - 10) ao pé da poltrona (y + 40)
    const sy = rug.y + 10 + Math.max(2, Math.floor((rug.h - 54) / 2));
    sofa = { x: sx, y: sy };
    table = { x: sx + 18, y: sy + 24 };
    if (withChair) armchair = { x: table.x - 26, y: table.y - 8 };
    // plantinha à direita do sofá, se couber no tapete; senão no canto de baixo à esquerda
    if (sx + 68 + 12 <= rug.x + rug.w - 2) smallPlant = { x: sx + 69, y: sy - 12 };
  }
  let smallPlantBeside = false;
  if (!smallPlant && W >= 160 && loungeH >= 80) {
    smallPlant = { x: 8, y: floorH - 22 };
    smallPlantBeside = true;
  }

  const spots: Spot[] = [];
  if (win) spots.push({ kind: 'janela', x: win.x + 30, y: wallH + 6, facing: 0, back: true });
  if (board) spots.push({ kind: 'quadro', x: board.x + 23, y: wallH + 6, facing: 0, back: true });
  spots.push({ kind: 'estante', x: shelf.x + 12, y: base + 7, facing: 0, back: true });
  if (coffee) {
    spots.push({ kind: 'cafe', x: coffee.x + 10, y: base + 10, facing: 0, back: true });
    spots.push({ kind: 'agua', x: coffee.x + 25, y: base + 10, facing: 0, back: true });
  }
  if (plant) spots.push({ kind: 'planta', x: plant.x - 6, y: plant.y + 26, facing: 1 });
  if (smallPlant) {
    // no canto de baixo, rega pelo lado; ao lado do sofá, pela frente
    if (smallPlantBeside) spots.push({ kind: 'planta', x: smallPlant.x + 20, y: smallPlant.y + 16, facing: -1 });
    else spots.push({ kind: 'planta', x: smallPlant.x + 6, y: smallPlant.y + 24, facing: 0, back: true });
  }
  if (sofa) for (const dx of [10, 31, 52]) spots.push({ kind: 'sofa', x: sofa.x + dx, y: sofa.y + 10, facing: 0 });
  // a poltrona conta como mais um lugar de sentar (folga, espera e cochilo), virada para a mesinha
  if (armchair) spots.push({ kind: 'sofa', x: armchair.x + 13, y: armchair.y + 17, facing: 1 });
  // de pé ao lado da mesinha, com a caneca
  if (table) spots.push({ kind: 'cafe', x: table.x + 37, y: table.y + 10, facing: -1 });
  if (printer) spots.push({ kind: 'impressora', x: printer.x + 10, y: printer.y + 29, facing: 0, back: true });
  spots.push({ kind: 'porta', x: door.x, y: door.y, facing: 0 });

  const layout: Layout = {
    orientation: 'retrato',
    scale,
    W,
    H,
    wallH,
    desks,
    spots,
    door,
    ponto,
    plaque,
    clock,
    window: win,
    frame,
    shelf,
    coffee,
    board,
    sofa,
    rug,
    plant,
    table,
    armchair,
    printer,
    smallPlant,
    mat,
    lounge: { x: 4, y: loungeY, w: W - 8, h: loungeH - 4 },
    controls: controlsBox(controls, scale, W, H),
    telao,
    grid: null as unknown as Grid,
  };
  layout.grid = buildGrid(layout);
  return layout;
}

/** Tudo o que é desenhado no fundo, com a caixa que ocupa (para conferir que cabe na tela). */
export function propBoxes(l: Layout): Array<{ name: string } & Box> {
  const out: Array<{ name: string } & Box> = [];
  if (l.plaque) out.push({ name: 'placa', x: l.plaque.x, y: l.plaque.y, w: measure(TITLE) + 13, h: 17 });
  if (l.ponto) out.push({ name: 'ponto', x: l.ponto.x, y: l.ponto.y, w: l.ponto.w + 2, h: l.ponto.h + 2 });
  if (l.clock) out.push({ name: 'relógio', x: l.clock.x - 7, y: l.clock.y - 7, w: 15, h: 15 });
  if (l.window) out.push({ name: 'janela', x: l.window.x - 6, y: l.window.y - 5, w: l.window.w + 12, h: l.window.h + 10 });
  if (l.board) out.push({ name: 'quadro branco', x: l.board.x, y: l.board.y, w: 47, h: 31 });
  if (l.frame) out.push({ name: 'funcionário do mês', x: l.frame.x, y: l.frame.y, w: 21, h: 25 });
  if (l.telao) out.push({ name: 'telão', x: l.telao.x, y: l.telao.y, w: l.telao.w + 1, h: l.telao.h + 1 });
  out.push({ name: 'porta', x: l.door.x - 14, y: l.wallH - 44, w: 28, h: 52 });
  if (l.shelf) out.push({ name: 'estante', x: l.shelf.x, y: l.shelf.base - 36, w: 26, h: 48 });
  if (l.coffee) out.push({ name: 'café e água', x: l.coffee.x - 2, y: l.coffee.base - 36, w: 34, h: 44 });
  if (l.plant) out.push({ name: 'planta', x: l.plant.x, y: l.plant.y - 1, w: 18, h: 29 });
  if (l.sofa) out.push({ name: 'sofá', x: l.sofa.x - 1, y: l.sofa.y - 10, w: 68, h: 24 });
  if (l.rug) out.push({ name: 'tapete', ...l.rug });
  if (l.table) out.push({ name: 'mesinha', x: l.table.x, y: l.table.y, ...DECOR_SIZE.mesinha });
  if (l.armchair) out.push({ name: 'poltrona', x: l.armchair.x, y: l.armchair.y, ...DECOR_SIZE.poltrona });
  if (l.printer) out.push({ name: 'impressora', x: l.printer.x, y: l.printer.y, ...DECOR_SIZE.impressora });
  if (l.smallPlant) out.push({ name: 'plantinha', x: l.smallPlant.x, y: l.smallPlant.y, ...DECOR_SIZE.plantinha });
  if (l.mat) out.push({ name: 'capacho', x: l.mat.x, y: l.mat.y - 1, w: l.mat.w, h: l.mat.h + 2 });
  for (const d of l.desks) out.push({ name: `mesa ${d.index}`, x: d.cx - 18, y: d.top + 8, w: 38, h: 41 });
  return out;
}

// ---------------------------------------------------------------------------
// Fundo estático

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export { dayPhase, isNight, type DayPhase } from './rotina.ts';

const SKY: Record<DayPhase, [string, string]> = {
  madrugada: ['#0d1330', '#1d2550'],
  manha: ['#8fd3f4', '#e4f4fb'],
  tarde: ['#4fa9de', '#a9dcf2'],
  pordosol: ['#5a3d7a', '#f58b3c'],
  noite: ['#141b3d', '#2c3570'],
};

/** `semPlanta`: a planta grande fica de fora (a sala desenha a que cresce com os commits, planta.ts). */
export function renderStatic(l: Layout, phase: DayPhase, semPlanta = false): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = l.W;
  c.height = l.H;
  const ctx = c.getContext('2d')!;
  const rnd = seeded(7);
  const { W, H, wallH } = l;

  // parede com listras verticais finas e o alto mais escuro (profundidade)
  rect(ctx, 0, 0, W, wallH, P.wall);
  for (let x = 0; x < W; x += 8) rect(ctx, x, 0, 3, wallH - 12, P.wallStripe);
  const wg = ctx.createLinearGradient(0, 0, 0, wallH - 13);
  wg.addColorStop(0, 'rgba(10,20,18,0.45)');
  wg.addColorStop(1, 'rgba(10,20,18,0)');
  ctx.fillStyle = wg;
  ctx.fillRect(0, 0, W, wallH - 13);
  rect(ctx, 0, 0, W, 3, P.wallDark);
  rect(ctx, 0, 3, W, 1, P.wallHi);
  // lambri
  rect(ctx, 0, wallH - 13, W, 13, P.wainscot);
  rect(ctx, 0, wallH - 13, W, 1, P.wainscotHi);
  for (let x = 4; x < W; x += 16) rect(ctx, x, wallH - 10, 12, 7, P.wainscotHi);
  for (let x = 4; x < W; x += 16) rect(ctx, x + 1, wallH - 9, 10, 5, P.wainscot);
  rect(ctx, 0, wallH - 2, W, 2, P.baseboard);

  // assoalho de nogueira em tábuas, com nós e veios
  for (let y = wallH, row = 0; y < H; y += 6, row++) {
    rect(ctx, 0, y, W, 6, row % 2 ? P.floorA : P.floorB);
    rect(ctx, 0, y + 5, W, 1, P.floorSeam);
    let x = -Math.floor(rnd() * 80);
    while (x < W) {
      const len = 56 + Math.floor(rnd() * 50);
      rect(ctx, x, y, 1, 5, P.floorSeam);
      // veios compridos e um ou outro nó
      for (let k = 0; k < 2; k++) if (rnd() < 0.6) rect(ctx, x + 3 + Math.floor(rnd() * (len - 20)), y + 1 + Math.floor(rnd() * 3), 6 + Math.floor(rnd() * 14), 1, P.floorShine);
      if (rnd() < 0.15) rect(ctx, x + 10 + Math.floor(rnd() * 30), y + 2, 2, 1, P.floorSeam);
      x += len;
    }
  }
  // sombra da parede no chão
  const fg = ctx.createLinearGradient(0, wallH, 0, wallH + 10);
  fg.addColorStop(0, 'rgba(12,6,3,0.45)');
  fg.addColorStop(1, 'rgba(12,6,3,0)');
  ctx.fillStyle = fg;
  ctx.fillRect(0, wallH, W, 10);

  // janela e a luz que ela joga no chão durante o dia
  if (l.window) {
    drawWindow(ctx, l.window, phase, rnd);
    if (!isNight(phase)) {
      const w = l.window;
      const warm = phase === 'pordosol' ? '255,170,100' : phase === 'tarde' ? '255,232,190' : '255,244,214';
      const a = phase === 'pordosol' ? 0.12 : 0.08;
      const lg = ctx.createLinearGradient(0, wallH, 0, wallH + 48);
      lg.addColorStop(0, `rgba(${warm},${a})`);
      lg.addColorStop(1, `rgba(${warm},0)`);
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(w.x + 2, wallH);
      ctx.lineTo(w.x + w.w - 2, wallH);
      ctx.lineTo(w.x + w.w + 20, wallH + 48);
      ctx.lineTo(w.x + 20, wallH + 48);
      ctx.closePath();
      ctx.fill();
    }
  }

  // placa com o nome da sala
  if (l.plaque) {
    const w = measure(TITLE) + 12;
    rect(ctx, l.plaque.x + 1, l.plaque.y + 1, w, 16, 'rgba(0,0,0,0.35)');
    rect(ctx, l.plaque.x, l.plaque.y, w, 16, P.deskEdge);
    rect(ctx, l.plaque.x + 1, l.plaque.y + 1, w - 2, 14, P.mustardDark);
    rect(ctx, l.plaque.x + 2, l.plaque.y + 2, w - 4, 12, P.mustard);
    rect(ctx, l.plaque.x + 3, l.plaque.y + 3, 1, 1, P.mustardDark);
    rect(ctx, l.plaque.x + w - 4, l.plaque.y + 3, 1, 1, P.mustardDark);
    drawText(ctx, TITLE, l.plaque.x + 6, l.plaque.y + 2, P.ink);
  }

  if (l.shelf) drawShelf(ctx, l.shelf.x, l.shelf.base, rnd);
  if (l.coffee) drawCoffee(ctx, l.coffee.x, l.coffee.base);
  if (l.board) drawWhiteboard(ctx, l.board.x, l.board.y);
  // o quadrinho de moldura dourada (l.frame) é o Claude do dia: desenhado a cada quadro (main.ts)
  if (l.telao) drawTelaoFrame(ctx, l.telao);

  // porta
  const dx = l.door.x - 11;
  rect(ctx, dx - 2, wallH - 44, 26, 44, P.deskEdge);
  rect(ctx, dx, wallH - 42, 22, 42, '#8a5a36');
  rect(ctx, dx + 2, wallH - 40, 8, 16, '#7a4e2e');
  rect(ctx, dx + 12, wallH - 40, 8, 16, '#7a4e2e');
  rect(ctx, dx + 2, wallH - 21, 8, 18, '#7a4e2e');
  rect(ctx, dx + 12, wallH - 21, 8, 18, '#7a4e2e');
  rect(ctx, dx + 17, wallH - 24, 2, 2, P.mustard);
  rect(ctx, dx - 3, wallH, 28, 3, '#3a2519');
  // capacho
  rect(ctx, dx - 1, wallH + 3, 24, 5, '#2f6c70');
  rect(ctx, dx, wallH + 4, 22, 3, '#3f8a8c');

  // canto de descanso: tapete, sofá, planta grande
  if (l.rug) {
    const { x: rx, y: ry, w: rw, h: rh } = l.rug;
    rect(ctx, rx, ry + 2, rw, rh, 'rgba(0,0,0,0.25)');
    rect(ctx, rx, ry, rw, rh, P.rugEdge);
    rect(ctx, rx + 2, ry + 2, rw - 4, rh - 4, P.rug);
    for (let y = ry + 5; y < ry + rh - 4; y += 6) for (let x = rx + 5 + ((y / 6) % 2) * 3; x < rx + rw - 4; x += 6) rect(ctx, x, y, 1, 1, P.rugDot);
  }
  if (l.mat) drawRunner(ctx, l.mat.x, l.mat.y, l.mat.w, l.mat.h);
  if (l.printer) drawPrinter(ctx, l.printer.x, l.printer.y);
  if (l.sofa) drawSofa(ctx, l.sofa.x, l.sofa.y);
  if (l.smallPlant) drawSmallPlant(ctx, l.smallPlant.x, l.smallPlant.y);
  if (l.table) drawCoffeeTable(ctx, l.table.x, l.table.y);
  if (l.armchair) drawArmchair(ctx, l.armchair.x, l.armchair.y);
  if (l.plant && !semPlanta) drawBigPlant(ctx, l.plant.x, l.plant.y);
  return c;
}

/** A janela sozinha numa fase do céu (para a vitrine). */
export function drawJanela(ctx: CanvasRenderingContext2D, w: Box, phase: DayPhase): void {
  drawWindow(ctx, w, phase, seeded(7));
}

/**
 * Estrelinhas da janela à noite, desenhadas a cada quadro: cada uma pisca no seu ritmo. Com movimento reduzido
 * ficam todas acesas, paradas. Só no céu de cima (os prédios cobrem o resto).
 */
export function drawStars(ctx: CanvasRenderingContext2D, w: Box, phase: DayPhase, t: number, calm: boolean): void {
  if (!isNight(phase)) return;
  const rnd = seeded(31);
  for (let i = 0; i < 14; i++) {
    const x = w.x + 2 + Math.floor(rnd() * (w.w - 18));
    const y = w.y + 2 + Math.floor(rnd() * (w.h - 14));
    const speed = 0.6 + rnd() * 1.4;
    const ph = rnd() * Math.PI * 2;
    // fora do caixilho do meio
    if (Math.abs(x - (w.x + w.w / 2)) < 2 || Math.abs(y - (w.y + w.h / 2)) < 2) continue;
    const k = calm ? 1 : 0.5 + 0.5 * Math.sin(t * speed * 2 + ph);
    if (k < 0.15) continue;
    ctx.fillStyle = k > 0.8 ? '#fff7d6' : 'rgba(255,247,214,0.55)';
    ctx.fillRect(x, y, 1, 1);
    // as mais brilhantes ganham uma cruzinha
    if (!calm && k > 0.95 && i % 3 === 0) {
      ctx.fillStyle = 'rgba(255,247,214,0.45)';
      ctx.fillRect(x - 1, y, 1, 1);
      ctx.fillRect(x + 1, y, 1, 1);
      ctx.fillRect(x, y - 1, 1, 1);
      ctx.fillRect(x, y + 1, 1, 1);
    }
  }
}

function drawWindow(ctx: CanvasRenderingContext2D, w: { x: number; y: number; w: number; h: number }, phase: DayPhase, rnd: () => number): void {
  const [top, bottom] = SKY[phase];
  const g = ctx.createLinearGradient(0, w.y, 0, w.y + w.h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  rect(ctx, w.x - 2, w.y - 2, w.w + 4, w.h + 4, P.deskEdge);
  ctx.fillStyle = g;
  ctx.fillRect(w.x, w.y, w.w, w.h);
  const night = isNight(phase);
  if (night) {
    // lua (as estrelas piscam: vêm de drawStars, a cada quadro)
    rect(ctx, w.x + w.w - 14, w.y + 4, 6, 6, '#f6f0c8');
    rect(ctx, w.x + w.w - 12, w.y + 4, 4, 4, top);
  } else if (phase === 'pordosol') {
    // sol grande e baixo, metade atrás dos prédios, e nuvens rosadas
    rect(ctx, w.x + 12, w.y + w.h - 13, 10, 8, '#ffd27a');
    rect(ctx, w.x + 13, w.y + w.h - 14, 8, 1, '#ffd27a');
    rect(ctx, w.x + 13, w.y + w.h - 12, 8, 6, '#ffe6a3');
    rect(ctx, w.x + 30, w.y + 6, 14, 2, '#f7a6a0');
    rect(ctx, w.x + 4, w.y + 10, 10, 1, '#f7a6a0');
  } else {
    rect(ctx, w.x + 8, w.y + 6, 14, 3, '#ffffff');
    rect(ctx, w.x + 11, w.y + 4, 8, 2, '#ffffff');
    rect(ctx, w.x + 34, w.y + 12, 12, 2, 'rgba(255,255,255,0.85)');
    // sol: alto à direita de manhã, mais baixo e amarelado à tarde
    if (phase === 'manha') rect(ctx, w.x + w.w - 12, w.y + 4, 6, 6, '#fff3a8');
    else rect(ctx, w.x + w.w - 20, w.y + 9, 6, 6, '#ffd877');
  }
  // prédios da cidade no horizonte
  let bx = w.x;
  while (bx < w.x + w.w) {
    const bw = 5 + Math.floor(rnd() * 7);
    const bh = 6 + Math.floor(rnd() * 12);
    const bwClamped = Math.min(bw, w.x + w.w - bx);
    rect(ctx, bx, w.y + w.h - bh, bwClamped, bh, night ? '#0b0f24' : phase === 'pordosol' ? '#3d2c4a' : '#5b7f9a');
    if (night) {
      for (let yy = w.y + w.h - bh + 2; yy < w.y + w.h - 1; yy += 3) {
        for (let xx = bx + 1; xx < bx + bwClamped - 1; xx += 2) if (rnd() < 0.35) rect(ctx, xx, yy, 1, 1, P.mustard);
      }
    }
    bx += bw + 1;
  }
  // caixilho
  rect(ctx, w.x + w.w / 2 - 1, w.y, 2, w.h, P.deskEdge);
  rect(ctx, w.x, w.y + w.h / 2 - 1, w.w, 2, P.deskEdge);
  // cortinas presas dos lados
  for (const cx of [w.x - 4, w.x + w.w - 2]) {
    rect(ctx, cx, w.y - 4, 6, w.h + 8, P.sofaDark);
    rect(ctx, cx + 1, w.y - 4, 4, w.h + 7, P.sofa);
    rect(ctx, cx + 2, w.y - 4, 1, w.h + 7, P.sofaHi);
  }
  rect(ctx, w.x - 6, w.y - 5, w.w + 12, 2, P.deskEdge);
  // peitoril com vasinhos
  rect(ctx, w.x - 4, w.y + w.h + 2, w.w + 8, 3, P.wainscotHi);
  rect(ctx, w.x + 4, w.y + w.h - 3, 5, 5, P.pot);
  rect(ctx, w.x + 3, w.y + w.h - 7, 3, 4, P.leaf);
  rect(ctx, w.x + 6, w.y + w.h - 8, 3, 5, P.leafHi);
  rect(ctx, w.x + w.w - 10, w.y + w.h - 3, 5, 5, P.pot);
  rect(ctx, w.x + w.w - 10, w.y + w.h - 6, 2, 3, P.leafDark);
  rect(ctx, w.x + w.w - 8, w.y + w.h - 9, 2, 6, P.leaf);
}

function drawShelf(ctx: CanvasRenderingContext2D, x: number, wallH: number, rnd: () => number): void {
  const top = wallH - 36;
  rect(ctx, x + 2, top + 2, 24, 46, 'rgba(0,0,0,0.3)');
  rect(ctx, x, top, 24, 46, P.deskEdge);
  rect(ctx, x + 2, top + 2, 20, 42, '#4a3220');
  const colors = [P.red, P.navy, P.mustard, P.mintDark, '#7a5cff', P.paper, P.pot];
  for (let shelf = 0; shelf < 4; shelf++) {
    const sy = top + 2 + shelf * 11;
    let bx = x + 3;
    while (bx < x + 20) {
      const bw = 2 + Math.floor(rnd() * 2);
      const bh = 6 + Math.floor(rnd() * 3);
      rect(ctx, bx, sy + 9 - bh, Math.min(bw, x + 21 - bx), bh, colors[Math.floor(rnd() * colors.length)]);
      bx += bw + (rnd() < 0.2 ? 2 : 0);
    }
    rect(ctx, x + 2, sy + 9, 20, 2, P.deskEdge);
  }
}

function drawCoffee(ctx: CanvasRenderingContext2D, x: number, wallH: number): void {
  // balcão
  rect(ctx, x - 2, wallH - 14, 34, 3, P.deskTopHi);
  rect(ctx, x - 2, wallH - 11, 34, 17, P.deskFront);
  rect(ctx, x - 2, wallH - 11, 34, 1, P.deskEdge);
  rect(ctx, x + 14, wallH - 9, 1, 13, P.deskEdge);
  rect(ctx, x + 6, wallH - 4, 4, 1, P.metal);
  rect(ctx, x + 20, wallH - 4, 4, 1, P.metal);
  rect(ctx, x - 2, wallH + 6, 34, 2, 'rgba(0,0,0,0.3)');
  // cafeteira
  rect(ctx, x + 2, wallH - 30, 14, 16, P.ink);
  rect(ctx, x + 3, wallH - 29, 12, 4, P.inkSoft);
  rect(ctx, x + 4, wallH - 28, 3, 2, P.red);
  rect(ctx, x + 5, wallH - 23, 8, 7, '#2a2230');
  rect(ctx, x + 7, wallH - 19, 4, 3, P.white);
  // galão de água
  rect(ctx, x + 20, wallH - 34, 10, 10, '#9fd8f0');
  rect(ctx, x + 21, wallH - 33, 3, 7, '#d7f1fb');
  rect(ctx, x + 23, wallH - 36, 4, 2, '#7bbfdc');
  rect(ctx, x + 20, wallH - 24, 10, 10, P.metal);
  rect(ctx, x + 24, wallH - 20, 2, 2, P.red);
}

function drawWhiteboard(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 1, y + 1, 46, 30, 'rgba(0,0,0,0.3)');
  rect(ctx, x, y, 46, 30, P.metalDark);
  rect(ctx, x + 1, y + 1, 44, 28, '#f4f6f2');
  // rabiscos: um fluxo de caixinhas
  rect(ctx, x + 5, y + 6, 8, 5, P.navy);
  rect(ctx, x + 6, y + 7, 6, 3, '#f4f6f2');
  rect(ctx, x + 14, y + 8, 6, 1, P.navy);
  rect(ctx, x + 21, y + 6, 8, 5, P.red);
  rect(ctx, x + 22, y + 7, 6, 3, '#f4f6f2');
  rect(ctx, x + 25, y + 12, 1, 5, P.red);
  rect(ctx, x + 21, y + 18, 8, 5, P.mintDark);
  rect(ctx, x + 22, y + 19, 6, 3, '#f4f6f2');
  rect(ctx, x + 33, y + 6, 8, 1, P.inkSoft);
  rect(ctx, x + 33, y + 9, 6, 1, P.inkSoft);
  rect(ctx, x + 33, y + 12, 7, 1, P.inkSoft);
  rect(ctx, x + 5, y + 18, 10, 1, P.inkSoft);
  rect(ctx, x + 5, y + 21, 7, 1, P.inkSoft);
  // aparador com pincéis
  rect(ctx, x + 4, y + 29, 38, 2, P.metalDark);
  rect(ctx, x + 8, y + 28, 4, 1, P.red);
  rect(ctx, x + 14, y + 28, 4, 1, P.navy);
}

function drawSofa(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 1, y + 11, 66, 3, 'rgba(0,0,0,0.3)');
  rect(ctx, x, y - 10, 66, 12, P.sofaDark);
  rect(ctx, x + 1, y - 9, 64, 10, P.sofa);
  for (const cx of [6, 24, 42]) rect(ctx, x + cx, y - 8, 17, 8, P.sofaHi);
  rect(ctx, x, y + 2, 66, 9, P.sofaDark);
  rect(ctx, x + 2, y + 2, 62, 6, P.sofa);
  rect(ctx, x - 1, y - 4, 6, 15, P.sofaDark);
  rect(ctx, x + 61, y - 4, 6, 15, P.sofaDark);
  rect(ctx, x + 2, y + 11, 3, 2, P.deskLeg);
  rect(ctx, x + 61, y + 11, 3, 2, P.deskLeg);
}

function drawBigPlant(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 3, y + 26, 13, 2, 'rgba(0,0,0,0.3)');
  rect(ctx, x + 3, y + 16, 12, 10, P.pot);
  rect(ctx, x + 2, y + 15, 14, 3, P.potDark);
  rect(ctx, x + 12, y + 18, 2, 7, P.potDark);
  const leaves: Array<[number, number, number, number, string]> = [
    [6, 2, 3, 13, P.leafDark], [2, 6, 5, 3, P.leaf], [10, 4, 6, 3, P.leaf], [0, 10, 6, 3, P.leafHi],
    [11, 9, 7, 3, P.leafHi], [4, 0, 3, 5, P.leaf], [9, -1, 3, 6, P.leafHi], [7, 12, 4, 4, P.leaf],
  ];
  for (const [lx, ly, w, h, c] of leaves) rect(ctx, x + lx, y + ly, w, h, c);
}

// ---------------------------------------------------------------------------
// Mesa (desenhada na ordem de profundidade, na frente de quem senta)

/** Onde fica a lâmpada do abajur de cada mesa (para a luz da noite). */
export function lampOf(d: Desk): Pt {
  return { x: d.cx + 15, y: d.top + 12 };
}

/**
 * Mesa com o dono, se está sentado. `bagunca` (0 a 2, pelos arquivos mexidos hoje; veja nivelDaBagunca) põe
 * uma pilhinha de papel pequena ao lado do notebook.
 */
export function drawDesk(ctx: CanvasRenderingContext2D, d: Desk, occupied: boolean, lit: boolean, t: number, night: boolean, bagunca = 0): void {
  const x = d.cx - 18;
  const y = d.top + 20;
  // sombra no chão
  ctx.fillStyle = 'rgba(10,5,2,0.32)';
  ctx.fillRect(x + 1, y + 13, 37, 3);
  // tampo
  rect(ctx, x, y, 36, 3, P.deskTopHi);
  rect(ctx, x, y + 3, 36, 5, P.deskTop);
  rect(ctx, x, y + 8, 36, 1, P.deskEdge);
  // frente e pés
  rect(ctx, x + 1, y + 9, 34, 4, P.deskFront);
  rect(ctx, x + 1, y + 13, 2, 2, P.deskLeg);
  rect(ctx, x + 33, y + 13, 2, 2, P.deskLeg);
  // gaveta com puxador
  rect(ctx, x + 23, y + 10, 9, 2, '#93693c');
  rect(ctx, x + 26, y + 10, 3, 1, P.mustardDark);

  // abajur no canto direito, aceso à noite quando tem gente
  const on = night && occupied;
  rect(ctx, d.cx + 13, y, 5, 1, P.ink);
  rect(ctx, d.cx + 15, y - 6, 1, 6, P.metalDark);
  rect(ctx, d.cx + 14, y - 7, 1, 1, P.metalDark);
  rect(ctx, d.cx + 12, y - 10, 6, 3, P.lampShade);
  rect(ctx, d.cx + 13, y - 11, 4, 1, P.lampShadeHi);
  rect(ctx, d.cx + 12, y - 10, 1, 3, P.lampShadeHi);
  rect(ctx, d.cx + 13, y - 7, 4, 1, on ? P.lampLight : '#8a8470');

  // enfeite no canto esquerdo
  const ex = x + 2;
  switch (d.decor) {
    case 0: // caneca
      rect(ctx, ex, y + 1, 3, 3, P.white);
      rect(ctx, ex + 3, y + 2, 1, 1, P.white);
      rect(ctx, ex, y + 1, 3, 1, '#6b3f22');
      break;
    case 1: // cacto
      rect(ctx, ex, y + 2, 4, 2, P.pot);
      rect(ctx, ex + 1, y - 2, 2, 4, P.leaf);
      rect(ctx, ex + 3, y - 1, 1, 2, P.leafHi);
      break;
    case 2: // pilha de papel
      rect(ctx, ex, y + 1, 6, 1, P.paper);
      rect(ctx, ex + 1, y + 2, 6, 1, '#e3d8c2');
      rect(ctx, ex, y + 3, 6, 1, P.paper);
      break;
    case 3: // porta-retrato
      rect(ctx, ex, y - 2, 4, 5, P.deskEdge);
      rect(ctx, ex + 1, y - 1, 2, 3, '#9fd0e8');
      break;
    case 4: // post-its
      rect(ctx, ex, y + 1, 3, 3, P.mustard);
      rect(ctx, ex + 2, y + 2, 3, 2, '#f78f88');
      break;
    default: // xícara com pires
      rect(ctx, ex, y + 3, 5, 1, P.metal);
      rect(ctx, ex + 1, y + 1, 3, 2, P.mint);
      break;
  }

  // pilhinha de papel de quem mexeu em arquivos hoje (1 ou 2 tamanhos, sempre pequena)
  if (bagunca > 0) {
    const p = pilhinhaDe(d);
    drawPilhinha(ctx, p.x, p.y, bagunca);
  }

  if (occupied && lit) {
    // notebook aberto de costas para nós; o brilho da tela sobe no rosto de quem digita
    const lx = d.cx - 6;
    rect(ctx, lx, y - 4, 12, 5, P.laptop);
    rect(ctx, lx + 1, y - 3, 10, 3, P.laptopHi);
    rect(ctx, lx + 5, y - 2, 2, 1, P.claude);
    rect(ctx, lx - 1, y + 1, 14, 2, P.laptop);
    ctx.fillStyle = `rgba(143,230,199,${0.28 + 0.12 * Math.sin(t * 3)})`;
    ctx.fillRect(lx, y - 5, 12, 1);
  } else {
    // notebook fechado
    rect(ctx, d.cx - 6, y + 2, 12, 2, P.laptop);
    rect(ctx, d.cx - 6, y + 2, 12, 1, P.laptopHi);
  }
}

/**
 * Pilhinha de papel à direita do notebook, discreta: 1 (três folhas) ou 2 (cinco folhas, um pouco mais alta).
 * Nunca chega ao chão nem cobre o notebook ou o abajur. Exportada para o gato (que derruba uma folha dela).
 */
export function drawPilhinha(ctx: CanvasRenderingContext2D, x: number, y: number, n: number): void {
  const folhas = n >= 2 ? 5 : 3;
  for (let i = 0; i < folhas; i++) rect(ctx, x + (i % 2), y - i, 5, 1, i % 2 ? '#e3d8c2' : P.paper);
}

/** Onde fica a pilhinha numa mesa (canto de cima à esquerda dela). */
export function pilhinhaDe(d: Desk): Pt {
  return { x: d.cx + 6, y: d.top + 24 };
}

/** Encosto da cadeira: alto atrás de quem senta; empurrada para baixo da mesa quando vazia. */
export function drawChair(ctx: CanvasRenderingContext2D, d: Desk, occupied: boolean): void {
  const x = d.cx - 10;
  const y = occupied ? d.top + 4 : d.top + 11;
  const h = d.top + 20 - y;
  rect(ctx, x + 2, y, 16, 1, P.chairDark);
  rect(ctx, x + 1, y + 1, 18, h - 1, P.chairDark);
  rect(ctx, x + 2, y + 1, 16, h - 2, P.chair);
  rect(ctx, x + 3, y + 2, 14, 1, P.chairHi);
  rect(ctx, x + 3, y + 2, 1, h - 4, P.chairHi);
  // botões do estofado
  rect(ctx, d.cx - 4, y + 4, 1, 1, P.chairDark);
  rect(ctx, d.cx + 3, y + 4, 1, 1, P.chairDark);
}

// ---------------------------------------------------------------------------
// Luz: tom da hora do dia, vinheta e escuridão com furos de luz à noite

const TINT: Record<DayPhase, string | null> = {
  madrugada: null,
  manha: 'rgba(255,236,190,0.04)',
  tarde: null,
  pordosol: 'rgba(255,128,64,0.12)',
  noite: null,
};
const DARK: Record<DayPhase, number> = { madrugada: 0.62, manha: 0, tarde: 0, pordosol: 0, noite: 0.52 };

/** Camada fixa (por tamanho e hora): tom do dia e vinheta. */
export function renderShade(l: Layout, phase: DayPhase): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = l.W;
  c.height = l.H;
  const ctx = c.getContext('2d')!;
  const tint = TINT[phase];
  if (tint) {
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, l.W, l.H);
  }
  const r = Math.max(l.W, l.H) * 0.75;
  const g = ctx.createRadialGradient(l.W / 2, l.H * 0.55, r * 0.45, l.W / 2, l.H * 0.55, r);
  g.addColorStop(0, 'rgba(8,4,12,0)');
  g.addColorStop(1, 'rgba(8,4,12,0.32)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, l.W, l.H);
  return c;
}

export interface Light {
  x: number;
  y: number;
  r: number;
}

let nightCanvas: HTMLCanvasElement | null = null;
const glowCache = new Map<number, HTMLCanvasElement>();

function glow(r: number): HTMLCanvasElement {
  let g = glowCache.get(r);
  if (g) return g;
  g = document.createElement('canvas');
  g.width = g.height = r * 2;
  const ctx = g.getContext('2d')!;
  const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, 'rgba(255,206,130,0.36)');
  grad.addColorStop(0.5, 'rgba(255,176,90,0.15)');
  grad.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, r * 2, r * 2);
  glowCache.set(r, g);
  return g;
}

/** À noite: escurece a sala, abre um círculo de luz em cada abajur aceso e esquenta em volta. */
export function drawNight(ctx: CanvasRenderingContext2D, l: Layout, phase: DayPhase, lights: Light[]): void {
  const dark = DARK[phase];
  if (!dark) return;
  if (!nightCanvas || nightCanvas.width !== l.W || nightCanvas.height !== l.H) {
    nightCanvas = document.createElement('canvas');
    nightCanvas.width = l.W;
    nightCanvas.height = l.H;
  }
  const n = nightCanvas.getContext('2d')!;
  n.globalCompositeOperation = 'source-over';
  n.clearRect(0, 0, l.W, l.H);
  n.fillStyle = `rgba(10,12,38,${dark})`;
  n.fillRect(0, 0, l.W, l.H);
  n.globalCompositeOperation = 'destination-out';
  for (const p of lights) {
    const g = n.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    g.addColorStop(0, 'rgba(0,0,0,0.95)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    n.fillStyle = g;
    n.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
  }
  ctx.drawImage(nightCanvas, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  for (const p of lights) {
    const r = Math.round(p.r * 0.8);
    ctx.drawImage(glow(r), Math.round(p.x - r), Math.round(p.y - r));
  }
  ctx.globalCompositeOperation = 'source-over';
}
