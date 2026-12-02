// Pegar um claudinho no colo: segurar para levantar, arrastar e soltar. Só enfeite: nada disto muda a
// sessão, o servidor ou a ponte. Aqui fica a lógica pura (segurar x clicar, onde pode cair, a queda e a
// poeirinha); o desenho e os eventos ficam em main.ts e actors.ts.

import { CELL, type Grid, type Layout, type Pt } from './room.ts';

/** Segurar parado por este tempo levanta o claudinho. */
export const HOLD_MS = 250;
/** Mexer mais que isto (px CSS) antes do tempo também levanta. */
export const MOVE_PX = 6;

/**
 * Um aperto em cima de um claudinho: vira arrasto depois de HOLD_MS ou de MOVE_PX; solto antes disso
 * é um clique comum (o `click` do navegador abre o crachá como sempre).
 */
export class PressGesture {
  dragging = false;
  readonly x0: number;
  readonly y0: number;
  readonly t0: number;
  constructor(x0: number, y0: number, t0: number) {
    this.x0 = x0;
    this.y0 = y0;
    this.t0 = t0;
  }

  /** O ponteiro andou. Devolve true no instante em que vira arrasto. */
  move(x: number, y: number, t: number): boolean {
    if (this.dragging) return false;
    if (Math.hypot(x - this.x0, y - this.y0) > MOVE_PX) return this.start();
    return this.poll(t);
  }

  /** Conferido a cada quadro: segurou tempo bastante? Devolve true no instante em que vira arrasto. */
  poll(t: number): boolean {
    if (this.dragging) return false;
    return t - this.t0 >= HOLD_MS ? this.start() : false;
  }

  /** Soltou: 'drop' se estava arrastando, senão 'click'. */
  release(): 'click' | 'drop' {
    return this.dragging ? 'drop' : 'click';
  }

  private start(): boolean {
    this.dragging = true;
    return true;
  }
}

// ---------------------------------------------------------------------------
// Onde pode cair

/** Cabe um claudinho de pé nesta célula (a mesma folga de `Grid.randomFree`). */
function standable(g: Grid, c: number, r: number): boolean {
  return g.free(c, r) && g.free(c - 1, r) && g.free(c + 1, r) && g.free(c, r + 1);
}

/**
 * Leva o ponto de queda (pés, em px do mundo) para o chão onde se anda: dentro da sala, fora das mesas,
 * dos móveis, da parede e da barra de controles (a grade já bloqueia tudo isso). Ponto válido fica onde
 * está; ponto bloqueado vai para o centro da célula livre mais próxima.
 */
export function clampDrop(l: Layout, x: number, y: number): Pt {
  const g = l.grid;
  const cx = Math.min(Math.max(x, 0), l.W - 1);
  const cy = Math.min(Math.max(y, 0), l.H - 1);
  const c0 = Math.floor(cx / CELL);
  const r0 = Math.floor(cy / CELL);
  if (standable(g, c0, r0)) return { x: cx, y: cy };
  let best: Pt | null = null;
  let bestD = Infinity;
  const maxD = Math.max(g.cols, g.rows);
  for (let d = 1; d <= maxD; d++) {
    // um anel mais longe que o melhor achado não tem como ganhar
    if (d * CELL - CELL > bestD) break;
    for (let dr = -d; dr <= d; dr++) {
      for (let dc = -d; dc <= d; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
        const c = c0 + dc;
        const r = r0 + dr;
        if (!standable(g, c, r)) continue;
        const px = c * CELL + CELL / 2;
        const py = r * CELL + CELL / 2;
        const dist = Math.hypot(px - cx, py - cy);
        if (dist < bestD) {
          bestD = dist;
          best = { x: px, y: py };
        }
      }
    }
  }
  return best ?? { ...l.door };
}

// ---------------------------------------------------------------------------
// Levantar, cair, achatar

/** Altura do colo, em px do mundo. */
export const LIFT_PX = 10;
/** Tempo para subir até o colo. */
export const LIFT_TIME = 0.12;
/** Queda da altura cheia (gravidade: começa devagar, chega rápido). */
export const FALL_TIME = 0.25;
/** Pousa achatado... */
export const SQUASH_TIME = 0.09;
/** ...e estica de volta um instante. */
export const REBOUND_TIME = 0.07;

/**
 * De que altura e em quanto tempo cai quem é solto. O claudinho cai de {@link LIFT_PX} em {@link FALL_TIME};
 * o agente secreto, mais leve, sobe menos e desce mais devagar ({@link MINI_FALL}).
 */
export interface FallSpec {
  /** altura do colo, em px do mundo */
  lift: number;
  /** tempo da queda da altura cheia */
  fall: number;
}
export const FULL_FALL: FallSpec = { lift: LIFT_PX, fall: FALL_TIME };

/** Altura enquanto está no colo, `t` segundos depois de levantar (sobe rápido e freia). */
export function holdLift(t: number, f: FallSpec = FULL_FALL): number {
  if (t <= 0) return 0;
  if (t >= LIFT_TIME) return f.lift;
  const k = 1 - t / LIFT_TIME;
  return Math.round(f.lift * (1 - k * k));
}

/** Quanto dura a queda de `h0` px (mais baixo cai mais rápido, como na gravidade). */
export function fallTime(h0: number, f: FallSpec = FULL_FALL): number {
  if (h0 <= 0) return 0;
  return f.fall * Math.sqrt(Math.min(1, h0 / f.lift));
}

/** Duração da queda inteira, do soltar até ficar normal. */
export function dropTotal(h0: number, f: FallSpec = FULL_FALL): number {
  return fallTime(h0, f) + SQUASH_TIME + REBOUND_TIME;
}

/** Altura `t` segundos depois de soltar de `h0` px. */
export function dropLift(t: number, h0: number, f: FallSpec = FULL_FALL): number {
  const T = fallTime(h0, f);
  if (t >= T || T === 0) return 0;
  if (t <= 0) return h0;
  const k = t / T;
  return Math.round(h0 * (1 - k * k));
}

/** Forma do corpo `t` segundos depois de soltar: -1 esticado caindo, 1 achatado no pouso, -1 no rebote, 0 normal. */
export function dropSquash(t: number, h0: number, f: FallSpec = FULL_FALL): -1 | 0 | 1 {
  const T = fallTime(h0, f);
  if (t < 0) return 0;
  if (t < T) return -1;
  if (t < T + SQUASH_TIME) return 1;
  if (t < T + SQUASH_TIME + REBOUND_TIME) return -1;
  return 0;
}

// ---------------------------------------------------------------------------
// Poeirinha do pouso

export const DUST_MIN = 6;
export const DUST_MAX = 10;
export const DUST_LIFE = 0.45;
/** O agente secreto é pequeno: a poeirinha dele tem 4 a 6 grãos, mais curtos. */
export const MINI_DUST_MIN = 4;
export const MINI_DUST_MAX = 6;

export interface Dust {
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  /** 0 cinza, 1 bege */
  tone: 0 | 1;
}

/**
 * Partículas de poeira num vetor fixo: nada é alocado depois de criado. Cheio, a mais velha é reaproveitada.
 */
export class DustPool {
  readonly items: Dust[];
  readonly cap: number;
  constructor(cap = 40) {
    this.cap = cap;
    this.items = [];
    for (let i = 0; i < cap; i++) this.items.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: DUST_LIFE, tone: 0 });
  }

  get count(): number {
    let n = 0;
    for (const p of this.items) if (p.alive) n++;
    return n;
  }

  /**
   * Uma nuvenzinha nos pés: `n` (6 a 10) grãos que abrem para os lados, sobem um pouco e somem.
   * `small` é a do agente secreto: 4 a 6 grãos, mais perto dos pés e mais lentos.
   */
  burst(x: number, y: number, n: number, rand: () => number, small = false): void {
    const lo = small ? MINI_DUST_MIN : DUST_MIN;
    const hi = small ? MINI_DUST_MAX : DUST_MAX;
    const k = Math.max(lo, Math.min(hi, Math.round(n)));
    const s = small ? 0.6 : 1;
    for (let i = 0; i < k; i++) {
      const p = this.slot();
      const side = i % 2 === 0 ? -1 : 1;
      p.alive = true;
      p.x = x + side * (1 + rand() * 3) * s;
      p.y = y - rand() * 2 * s;
      p.vx = side * (14 + rand() * 16) * s;
      p.vy = -(5 + rand() * 7) * s;
      p.life = 0;
      p.max = (DUST_LIFE - 0.05 + rand() * 0.05) * (small ? 0.8 : 1);
      p.tone = i % 3 === 0 ? 1 : 0;
    }
  }

  step(dt: number): void {
    const drag = Math.max(0, 1 - 5 * dt);
    for (const p of this.items) {
      if (!p.alive) continue;
      p.life += dt;
      if (p.life >= p.max) {
        p.alive = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy = p.vy * drag + 18 * dt; // sobe um pouco e assenta
    }
  }

  clear(): void {
    for (const p of this.items) p.alive = false;
  }

  /** Um grão livre; sem nenhum, o mais velho. */
  private slot(): Dust {
    let oldest = this.items[0];
    for (const p of this.items) {
      if (!p.alive) return p;
      if (p.life / p.max > oldest.life / oldest.max) oldest = p;
    }
    return oldest;
  }
}

// ---------------------------------------------------------------------------
// Agente secreto no colo

/** O agente secreto sobe menos... */
export const MINI_LIFT_PX = 6;
/** ...e cai devagarinho, como quem flutua um pouco. */
export const MINI_FALL_TIME = 0.32;
export const MINI_FALL: FallSpec = { lift: MINI_LIFT_PX, fall: MINI_FALL_TIME };

/** Caixa do desenho do agente secreto em volta dos pés (px do mundo): o corpo, os braços e o walkie. */
export const MINI_BOX = { half: 6, up: 12, down: 1 } as const;
/** Folga em volta da caixa: o agente é pequeno, então dá para pegar mesmo errando por pouco. */
export const MINI_PAD = 3;
/** Caixa do claudinho (de onde estão os pés até o topo da cabeça, que vem de fora). */
export const AVATAR_HALF = 10;

export interface MiniHit {
  key: string;
  x: number;
  y: number;
  /** altura do pulinho ou do colo */
  lift: number;
  dying: boolean;
}
export interface AvatarHit {
  id: string;
  x: number;
  y: number;
  /** topo clicável (cabeça, já com o pulo) */
  top: number;
}
export type Hit = { kind: 'avatar' | 'mini'; id: string } | null;

function inMini(m: MiniHit, x: number, y: number, pad: number): boolean {
  const feet = m.y - m.lift;
  return Math.abs(x - m.x) <= MINI_BOX.half + pad && y >= feet - MINI_BOX.up - pad && y <= feet + MINI_BOX.down + pad;
}

/**
 * Quem está debaixo do ponteiro (px do mundo). Em cima do desenho de um agente secreto, é ele, mesmo na frente
 * do chefe ou da plaquinha dele (os agentes rodeiam os pés, bem onde fica a plaquinha); depois a plaquinha
 * (`label`, já conferida por quem chama, em px da tela); em cima de um claudinho, é o claudinho; só então a
 * folga em volta dos agentes conta, para a folga não roubar o chefe. Empate: quem está mais na frente (pés mais
 * embaixo) e, na folga, o mais perto.
 */
export function pickAt(x: number, y: number, minis: readonly MiniHit[], avatars: readonly AvatarHit[], label: Hit = null): Hit {
  let mini: MiniHit | null = null;
  for (const m of minis) if (!m.dying && inMini(m, x, y, 0) && (!mini || m.y > mini.y)) mini = m;
  if (mini) return { kind: 'mini', id: mini.key };
  if (label) return label;
  let av: AvatarHit | null = null;
  for (const a of avatars) {
    if (Math.abs(x - a.x) <= AVATAR_HALF && y >= a.top && y <= a.y + 2 && (!av || a.y > av.y)) av = a;
  }
  if (av) return { kind: 'avatar', id: av.id };
  let near: MiniHit | null = null;
  let nearD = Infinity;
  for (const m of minis) {
    if (m.dying || !inMini(m, x, y, MINI_PAD)) continue;
    const d = Math.hypot(x - m.x, y - (m.y - m.lift - MINI_BOX.up / 2));
    if (d < nearD) {
      nearD = d;
      near = m;
    }
  }
  return near ? { kind: 'mini', id: near.key } : null;
}

// ---------------------------------------------------------------------------
// Bravo de tanto ser arrastado

/** Janela em que as solturas contam. */
export const TEMPER_WINDOW_MS = 60_000;
/** Na 4ª soltura dentro da janela, fica bravo ("mais de 3 vezes"). */
export const TEMPER_DROPS = 4;
/** Quanto dura a braveza (cada soltura nova enquanto bravo renova). */
export const TEMPER_MS = 8_000;

/** Humor de quem é arrastado: quando foi solto nas últimas vezes e até quando está bravo. */
export interface Temper {
  /** instantes das solturas que ainda contam (ms, no relógio de quem chama) */
  readonly drops: readonly number[];
  /** bravo até este instante (0 = calmo) */
  readonly until: number;
}
export const CALM_TEMPER: Temper = { drops: [], until: 0 };

/**
 * Foi solto depois de arrastado (só soltura de verdade, clique não conta) no instante `now`. Bravo, renova o
 * tempo; calmo, guarda a soltura e, na {@link TEMPER_DROPS}ª dentro de {@link TEMPER_WINDOW_MS}, fica bravo.
 * Ao ficar bravo o contador zera: depois de esfriar, precisa de outras 4.
 */
export function temperDrop(s: Temper, now: number): Temper {
  if (now < s.until) return { drops: [], until: now + TEMPER_MS };
  const drops = [...s.drops.filter((t) => now - t < TEMPER_WINDOW_MS && t <= now), now];
  if (drops.length >= TEMPER_DROPS) return { drops: [], until: now + TEMPER_MS };
  return { drops, until: 0 };
}

/** Está bravo no instante `now`? */
export function isAngry(s: Temper, now: number): boolean {
  return now < s.until;
}

/** Quanto falta para esfriar (ms; 0 se calmo). */
export function angryLeft(s: Temper, now: number): number {
  return Math.max(0, s.until - now);
}
