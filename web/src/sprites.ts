// Sprites desenhados pixel a pixel em canvas pequenos e guardados em cache.
// O claudinho é o mascote do Claude: um bloco laranja de feltro, mais largo que alto, com dois olhos
// pretos altos e estreitos, sem boca, dois tocos de braço dos lados e quatro perninhas embaixo.
// O agente secreto (subagente) é o mesmo bloco de óculos escuros, terno, gravata, ponto no ouvido,
// crachá e um walkie-talkie na mão.

import { P } from './palette.ts';
import { drawText, measure } from './font.ts';
import { HAT_BOX } from './hat.ts';

export type Pose =
  | 'stand' | 'walk0' | 'walk1' | 'walk2' | 'walk3' | 'sit' | 'type0' | 'type1' | 'wave0' | 'wave1'
  | 'back' | 'sleep' | 'mug' | 'water' | 'stretch' | 'talk' | 'read' | 'whistle'
  /** no colo de alguém: pernas penduradas balançando e bracinhos para cima */
  | 'dangle0' | 'dangle1'
  /** sentado, espreguiçando (os dois braços lá em cima) */
  | 'sitStretch';
export type Facing = -1 | 0 | 1;
/** -1 esticado (no ar), 0 normal, 1 achatado (preparando ou pousando o pulo) */
export type Squash = -1 | 0 | 1;

export const SPRITE_W = 28;
export const SPRITE_H = 30;
/** Pés do sprite (ponto de ancoragem) em coordenadas do sprite. */
export const ANCHOR_X = 14;
export const ANCHOR_Y = 29;

export const MINI_W = 18;
export const MINI_H = 18;
export const MINI_ANCHOR_X = 9;
export const MINI_ANCHOR_Y = 17;

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function px(ctx: Ctx, x: number, y: number, color: string, w = 1, h = 1): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

const cache = new Map<string, HTMLCanvasElement>();

// ---------------------------------------------------------------------------
// Corpo genérico (tamanho cheio e mini)

interface Spec {
  cx: number;
  ground: number; // última linha das pernas
  bw: number;
  bh: number;
  legH: number;
  legW: number;
  armW: number;
  armH: number;
  eyeW: number;
  eyeH: number;
  squashStep: number;
  mini: boolean;
}

const FULL: Spec = { cx: ANCHOR_X, ground: ANCHOR_Y - 1, bw: 14, bh: 11, legH: 3, legW: 2, armW: 2, armH: 3, eyeW: 2, eyeH: 4, squashStep: 2, mini: false };
const MINI: Spec = { cx: MINI_ANCHOR_X, ground: MINI_ANCHOR_Y - 1, bw: 10, bh: 8, legH: 2, legW: 1, armW: 1, armH: 2, eyeW: 1, eyeH: 2, squashStep: 1, mini: true };

/** Geometria resolvida de um quadro: onde ficam corpo, olhos e braços. */
interface Geo {
  bx: number;
  by: number;
  bw: number;
  bh: number;
  top: number; // linha do contorno de cima
  bottom: number; // última linha do corpo
  ex1: number;
  ex2: number;
  ey: number;
  eyeW: number;
  eyeH: number;
  armY: number;
  armL: number; // x do braço esquerdo
  armR: number; // x do braço direito
  mid: number; // primeira das duas colunas do meio
  mini: boolean;
  /** quanto o braço direito subiu (o walkie vai junto) */
  dr: number;
}

interface BodyOpts {
  pose: Pose;
  facing: Facing;
  blink: boolean;
  squash: Squash;
  /** quadro do balanço dos braços */
  bob: number;
  agent: boolean;
  /** susto (no colo): olhos viram quadradinhos arregalados */
  surprised?: boolean;
  /** abana o braço direito lá no alto (0 ou 1: quadro do aceno) */
  wave?: number;
  /** bravo: feltro vermelho e olhos apertados (sobrancelhas e boca vêm de {@link drawAngryFace}) */
  angry?: boolean;
  /** feliz (carinho, chapéu de volta): olhos fechados em arco e bochechas coradas */
  happy?: boolean;
}

/** Cores do feltro: laranja de sempre ou vermelho de bravo. */
const FELT = { base: P.claude, light: P.claudeLight, shade: P.claudeShade, felt: P.claudeFelt };
const FELT_ANGRY = { base: P.angry, light: P.angryLight, shade: P.angryShade, felt: P.angryFelt };

function drawBody(ctx: Ctx, s: Spec, o: BodyOpts): Geo {
  const { pose } = o;
  const F = o.angry ? FELT_ANGRY : FELT;
  const seated = pose === 'sit' || pose === 'type0' || pose === 'type1' || pose === 'sleep' || pose === 'read' || pose === 'sitStretch';
  const walk = pose.startsWith('walk') ? Number(pose[4]) : -1;
  const dangle = pose === 'dangle0' ? 0 : pose === 'dangle1' ? 1 : -1;
  const sq = o.squash * s.squashStep + (pose === 'sleep' ? 1 : 0);
  const bw = s.bw + sq;
  const bh = s.bh - sq;
  let legH = seated ? 0 : s.legH - o.squash;
  if (walk === 1 || walk === 3) legH += 1; // corpo no alto do passo
  if (dangle >= 0) legH += 1; // pernas esticadas, penduradas
  const bottom = seated ? s.ground - 2 : s.ground - legH - 1;
  const by = bottom - bh + 1;
  const bx = s.cx - Math.floor(bw / 2);

  // pernas: quatro tocos em dois pares; no passo, um par de cada vez sobe
  if (legH > 0) {
    const w = s.legW;
    const offs = w === 2 ? [1, 4, bw - 6, bw - 3] : [1, 3, bw - 4, bw - 2];
    offs.forEach((off, i) => {
      const lift = (walk === 0 && i % 2 === 0) || (walk === 2 && i % 2 === 1) || (dangle >= 0 && i % 2 === dangle) ? 1 : 0;
      const h = legH - lift;
      // penduradas, as pernas de fora balançam para os lados
      const swing = dangle < 0 ? 0 : i === 0 ? (dangle ? -1 : 0) : i === 3 ? (dangle ? 0 : 1) : 0;
      const lx = bx + off + swing;
      const ly = bottom + 2;
      px(ctx, lx, ly, F.base, w, h);
      if (w === 2) px(ctx, lx + 1, ly, F.shade, 1, h);
      px(ctx, lx, ly + h - 1, P.claudeOutline, w, 1);
    });
  }

  // contorno sem as quinas, para o bloco não parecer recortado a faca
  px(ctx, bx, by - 1, P.claudeOutline, bw, 1);
  px(ctx, bx, bottom + 1, P.claudeOutline, bw, 1);
  px(ctx, bx - 1, by, P.claudeOutline, 1, bh);
  px(ctx, bx + bw, by, P.claudeOutline, 1, bh);
  // feltro: base, luz em cima e à esquerda, sombra embaixo e à direita, fiapos discretos
  px(ctx, bx, by, F.base, bw, bh);
  for (let y = by + 1; y < bottom; y++) {
    for (let x = bx + 1; x < bx + bw - 1; x++) if ((x * 7 + y * 13) % 11 === 0) px(ctx, x, y, F.felt);
  }
  px(ctx, bx, by, F.light, bw - 1, 1);
  px(ctx, bx, by, F.light, 1, Math.max(1, bh - 2));
  px(ctx, bx + bw - 1, by + 1, F.shade, 1, bh - 1);
  px(ctx, bx, bottom, F.shade, bw, 1);

  // olhos: dois retângulos pretos altos e estreitos, separados, no alto do rosto
  const eyeW = s.eyeW;
  const eyeH = s.eyeH + (o.squash === -1 ? 1 : 0) - (o.squash === 1 && !s.mini ? 1 : 0);
  const sh = o.facing;
  const ex1 = (s.mini ? bx + 2 : bx + Math.floor(bw / 2) - 4) + sh;
  const ex2 = (s.mini ? bx + bw - 3 : bx + Math.ceil(bw / 2) + 2) + sh;
  const ey = by + Math.max(1, Math.floor(bh * 0.22));
  if (pose === 'back') {
    // de costas: sem olhos, só a costura do feltro
    px(ctx, bx + Math.floor(bw / 2) - 1, by + 2, F.felt, 2, bh - 4);
  } else if (!o.agent) {
    if (o.blink || pose === 'sleep') {
      // piscar: o olho encolhe até virar um risco
      const ly = ey + Math.floor(eyeH / 2);
      px(ctx, ex1, ly, P.eye, eyeW, 1);
      px(ctx, ex2, ly, P.eye, eyeW, 1);
    } else if (o.angry) {
      // bravo: olhos apertados, com a quina de fora cortada (as sobrancelhas descem para o meio)
      const h = Math.max(1, eyeH - 1);
      px(ctx, ex1, ey + 1, P.eye, eyeW, h);
      px(ctx, ex2, ey + 1, P.eye, eyeW, h);
      if (!s.mini && eyeW > 1) {
        px(ctx, ex1, ey + 1, F.base, 1, 1);
        px(ctx, ex2 + eyeW - 1, ey + 1, F.base, 1, 1);
      }
    } else if (o.happy && !s.mini) {
      // feliz: olhinhos fechados em arco (∩) e bochecha corada
      for (const ex of [ex1, ex2]) {
        px(ctx, ex, ey + 1, P.eye, eyeW, 1);
        px(ctx, ex - 1, ey + 2, P.eye, 1, 1);
        px(ctx, ex + eyeW, ey + 2, P.eye, 1, 1);
      }
      px(ctx, ex1 - 2, ey + eyeH, P.cheek, 2, 1);
      px(ctx, ex2 + eyeW, ey + eyeH, P.cheek, 2, 1);
    } else if (o.surprised) {
      // susto: quadradinhos arregalados com um brilho
      const q = s.mini ? eyeW : eyeW + 1;
      px(ctx, ex1, ey + 1, P.eye, q, q);
      px(ctx, ex2, ey + 1, P.eye, q, q);
      if (!s.mini) {
        px(ctx, ex1, ey + 1, P.paper, 1, 1);
        px(ctx, ex2, ey + 1, P.paper, 1, 1);
      }
    } else {
      px(ctx, ex1, ey, P.eye, eyeW, eyeH);
      px(ctx, ex2, ey, P.eye, eyeW, eyeH);
    }
  }

  // braços: tocos dos lados, na meia altura
  const armY = by + Math.floor(bh / 2) - 1;
  const aw = s.armW;
  const ah = s.armH;
  const armL = bx - 1 - aw;
  const armR = bx + bw + 1;
  const sleeve = o.agent ? P.suit : F.base;
  const sleeveShade = o.agent ? P.suitHi : F.shade;
  const arm = (x: number, y: number, left: boolean) => {
    px(ctx, x, y - 1, P.claudeOutline, aw, 1);
    px(ctx, x, y + ah, P.claudeOutline, aw, 1);
    px(ctx, left ? x - 1 : x + aw, y, P.claudeOutline, 1, ah);
    px(ctx, x, y, sleeve, aw, ah);
    px(ctx, x, y + ah - 1, sleeveShade, aw, 1);
  };
  let dl = 0;
  let dr = 0;
  const b = o.bob & 1;
  switch (pose) {
    case 'type0': dl = 1; break;
    case 'type1': dr = 1; break;
    case 'wave0': dr = -ah - 2; break;
    case 'wave1': dr = -ah - 3; break;
    case 'stretch': dl = -ah - 3; dr = -ah - 3; break;
    case 'sitStretch': dl = -ah - 3; dr = -ah - 3; break;
    case 'talk': dl = -b; break;
    case 'whistle': dr = -2 - b; break;
    case 'walk0': dl = -1; break;
    case 'walk2': dr = -1; break;
    case 'stand': dl = -b; dr = -b; break;
    case 'sleep': dl = 1; dr = 1; break;
    case 'dangle0': dl = -2; dr = -3; break;
    case 'dangle1': dl = -3; dr = -2; break;
    default: break;
  }
  if (o.wave !== undefined) dr = -ah - 2 - (o.wave & 1);
  arm(armL, armY + dl, true);
  arm(armR, armY + dr, false);

  return { bx, by, bw, bh, top: by - 1, bottom, ex1, ex2, ey, eyeW, eyeH, armY, armL, armR, mid: bx + Math.floor(bw / 2) - 1, mini: s.mini, dr };
}

// ---------------------------------------------------------------------------
// Agente secreto: óculos, terno, gravata, ponto no ouvido e crachá

/** `askew`: óculos tortos, a metade direita escorregou um pixel (agente aflito, no colo). */
function drawAgentOutfit(ctx: Ctx, g: Geo, pose: Pose, askew = false): void {
  const { bx, bw, bottom, ey, mid } = g;
  const back = pose === 'back';
  // paletó na metade de baixo, com lapelas, camisa branca e gravata preta
  const ys = ey + (g.mini ? 4 : 4);
  if (ys <= bottom) {
    px(ctx, bx, ys, P.suit, bw, bottom - ys + 1);
    if (!back) {
      if (g.mini) {
        px(ctx, mid, ys, P.white, 2, 2);
        px(ctx, mid, ys + 1, P.suit, 1, 1);
      } else {
        px(ctx, mid - 1, ys, P.white, 4, 1); // camisa em V
        px(ctx, mid, ys + 1, P.white, 2, 2);
        px(ctx, mid, ys + 1, P.suit, 1, bottom - ys); // gravata
        px(ctx, mid + 1, ys + 2, P.suit, 1, bottom - ys - 2);
        px(ctx, mid - 2, ys + 1, P.suitHi, 1, 2); // lapelas
        px(ctx, mid + 3, ys + 1, P.suitHi, 1, 2);
        // crachá "CLAUDE / AGENTE SECRETO", abstraído: cartãozinho branco com faixa laranja
        px(ctx, bx + 1, ys + 2, P.white, 2, 2);
        px(ctx, bx + 1, ys + 2, P.claude, 2, 1);
      }
    }
  }
  if (back) return;
  // óculos escuros envolventes cobrindo a faixa dos olhos
  const gh = g.mini ? 2 : 3;
  const tilt = askew ? 1 : 0;
  const ey2 = ey + tilt; // a metade direita, torta
  const half = mid + 1 - (bx - 1);
  px(ctx, bx - 1, ey, P.suit, half, 1); // hastes que dão a volta
  px(ctx, mid + 1, ey2, P.suit, bx + bw + 1 - mid, 1);
  px(ctx, g.ex1 - 1, ey, P.suit, mid + 1 - (g.ex1 - 1), g.mini ? 1 : 2);
  px(ctx, mid + 1, ey2, P.suit, g.ex2 + g.eyeW - mid, g.mini ? 1 : 2);
  px(ctx, g.ex1 - 1, ey, P.suit, g.eyeW + 2, gh);
  px(ctx, g.ex2 - 1, ey2, P.suit, g.eyeW + 2, gh);
  px(ctx, g.ex1, ey, P.lens, 1, 1);
  px(ctx, g.ex2, ey2, P.lens, 1, 1);
  // a lente escorregou: o olhinho aparece por cima dela
  if (askew) px(ctx, g.ex2, ey, P.eye, 1, 1);
  // ponto no ouvido com o fio enrolado descendo pelo lado direito
  const ex = bx + bw - 1;
  px(ctx, ex + 1, ey + 1, P.metal, 1, 1);
  // o fio desce colado na borda do bloco, alternando claro e escuro como um cabo enrolado
  const wire = g.mini ? 2 : 4;
  for (let i = 0; i < wire; i++) px(ctx, ex + 1, ey + 2 + i, i & 1 ? P.metalDark : '#e3e8ec', 1, 1);
}

/**
 * Cara brava por cima do rosto: sobrancelhas inclinadas para dentro e, sem óculos, uma boca reta e torta.
 * Desenhada depois da roupa, para as sobrancelhas aparecerem por cima dos óculos do agente.
 */
function drawAngryFace(ctx: Ctx, g: Geo, agent: boolean): void {
  const { ex1, ex2, ey, eyeW } = g;
  const brow = agent ? P.ink : P.eye;
  // esquerda: de fora e de cima, descendo até a ponta de dentro do olho
  px(ctx, ex1 - 1, ey - 2, brow, 1, 1);
  px(ctx, ex1, ey - 1, brow, 1, 1);
  px(ctx, ex1 + eyeW - 1, ey, brow, 1, 1);
  // direita, espelhada
  px(ctx, ex2 + eyeW, ey - 2, brow, 1, 1);
  px(ctx, ex2 + eyeW - 1, ey - 1, brow, 1, 1);
  px(ctx, ex2, ey, brow, 1, 1);
  if (agent) return;
  // boca: risco reto que entorta num canto
  const my = Math.min(ey + g.eyeH + 1, g.bottom - 2);
  px(ctx, g.mid - 1, my, P.eye, 3, 1);
  px(ctx, g.mid + 2, my - 1, P.eye, 1, 1);
}

/** Walkie-talkie na mão direita do agente. */
function drawWalkie(ctx: Ctx, g: Geo, tick: number, raised: number): void {
  const x = g.armR + (g.mini ? 1 : 2);
  const y = g.armY - (g.mini ? 1 : 3) + raised;
  if (g.mini) {
    px(ctx, x, y, P.ink, 1, 3);
    px(ctx, x, y - 1, P.metalDark, 1, 1);
    return;
  }
  px(ctx, x, y, P.ink, 2, 5);
  px(ctx, x, y - 2, P.metalDark, 1, 2);
  px(ctx, x + 1, y + 1, tick & 1 ? P.red : P.inkSoft, 1, 1);
  px(ctx, x, y + 3, P.metalDark, 2, 1);
}

// ---------------------------------------------------------------------------
// Claudinho em tamanho cheio

export interface ClaudinhoOpts {
  pose: Pose;
  facing: Facing;
  blink: boolean;
  costume: string;
  /** piscar da antena, balanço dos braços etc. */
  tick: number;
  squash?: Squash;
  /** no colo: cara de susto */
  surprised?: boolean;
  /** bravo de tanto ser arrastado: vermelho e de cara fechada (ganha do susto) */
  angry?: boolean;
  /** feliz: olhos em arco e bochecha corada (o susto e a braveza ganham) */
  happy?: boolean;
}

export function claudinho(o: ClaudinhoOpts): HTMLCanvasElement {
  const sq = o.squash ?? 0;
  const key = `${o.pose}|${o.facing}|${o.blink ? 1 : 0}|${o.costume}|${o.tick & 1}|${sq}|${o.surprised && !o.angry ? 1 : 0}|${o.angry ? 1 : 0}|${o.happy ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = canvas(SPRITE_W, SPRITE_H);
  drawClaudinho(ctx, o, sq);
  cache.set(key, c);
  return c;
}

function drawClaudinho(ctx: Ctx, o: ClaudinhoOpts, squash: Squash): void {
  const { pose } = o;
  const agent = o.costume === 'agente';
  const angry = !!o.angry;
  const g = drawBody(ctx, FULL, { pose, facing: o.facing, blink: o.blink, squash, bob: o.tick, agent, surprised: o.surprised && !angry, angry, happy: o.happy && !o.surprised && !angry });
  if (agent) {
    drawAgentOutfit(ctx, g, pose);
    if (pose !== 'back') drawWalkie(ctx, g, o.tick, pose === 'wave0' || pose === 'wave1' ? -5 : 0);
  }
  if (angry && pose !== 'back' && pose !== 'sleep') drawAngryFace(ctx, g, agent);

  // adereços de atividade
  const ax = g.armR;
  if (pose === 'read') {
    // livro aberto nas mãos, cobrindo a parte de baixo
    const y = g.armY;
    const lx = g.bx + 1;
    const half = Math.floor((g.bw - 2) / 2);
    px(ctx, lx - 1, y, P.navy, g.bw, 6);
    px(ctx, lx, y + 1, P.paper, half - 1, 4);
    px(ctx, g.mid + 2, y + 1, P.paper, half - 1, 4);
    px(ctx, lx + 1, y + 2, P.grayDark, 3, 1);
    px(ctx, g.mid + 3, y + 2, P.grayDark, 3, 1);
    px(ctx, lx + 1, y + 3, P.grayDark, 2, 1);
    px(ctx, g.mid, y, P.ink, 2, 6);
  }
  if (pose === 'mug') {
    const y = g.armY - 2;
    px(ctx, ax, y, P.white, 3, 4);
    px(ctx, ax + 3, y + 1, P.white, 1, 2);
    px(ctx, ax, y, '#6b3f22', 3, 1);
  }
  if (pose === 'water') {
    const y = g.armY - 1;
    px(ctx, ax, y, P.mintDark, 4, 3);
    px(ctx, ax + 4, y - 1, P.mintDark, 2, 1);
    px(ctx, ax + 1, y, P.mint, 2, 1);
  }

  if (!agent) drawCostume(ctx, o.costume, g, o.tick, pose === 'back');
}

function drawCostume(ctx: Ctx, costume: string, g: Geo, tick: number, back: boolean): void {
  const { bx, bw, top, mid, ey } = g;
  const right = bx + bw - 1;
  switch (costume) {
    case 'headset': {
      const d = P.ink;
      // arco por cima do bloco e conchas dos lados, na altura dos olhos
      px(ctx, bx + 1, top - 2, d, bw - 2, 1);
      px(ctx, bx, top - 1, d, 1, 1);
      px(ctx, right, top - 1, d, 1, 1);
      px(ctx, bx - 2, ey - 1, d, 2, 4);
      px(ctx, right + 1, ey - 1, d, 2, 4);
      px(ctx, bx - 2, ey, P.red, 1, 2);
      px(ctx, right + 2, ey, P.red, 1, 2);
      if (!back) {
        // microfone até a frente
        px(ctx, bx, ey + 3, d, 1, 1);
        px(ctx, bx + 1, ey + 4, d, 2, 1);
        px(ctx, bx + 3, ey + 4, P.metal, 1, 1);
      }
      break;
    }
    case 'antena': {
      px(ctx, mid + 1, top - 6, P.metalDark, 1, 6);
      px(ctx, mid, top - 8, tick & 1 ? P.red : '#ff8a80', 3, 2);
      px(ctx, mid - 1, top - 1, P.metal, 5, 1);
      break;
    }
    case 'capacete': {
      // capacete de obra amarelo apoiado no topo plano
      px(ctx, bx + 2, top - 4, P.mustard, bw - 4, 1);
      px(ctx, bx + 1, top - 3, P.mustard, bw - 2, 3);
      px(ctx, bx + 1, top - 1, P.mustardDark, bw - 2, 1);
      px(ctx, bx - 2, top, P.mustardDark, bw + 4, 1);
      px(ctx, mid, top - 4, '#fff3c4', 2, 3);
      break;
    }
    case 'gravata': {
      if (back) break;
      const y = g.bottom - 4;
      px(ctx, mid - 2, y, P.white, 2, 1);
      px(ctx, mid + 2, y, P.white, 2, 1);
      px(ctx, mid, y, P.navy, 2, 4);
      px(ctx, mid + 1, y + 1, '#4a5d9e', 1, 2);
      break;
    }
    case 'maquininha': {
      // maquininha de cartão segura pelo toco esquerdo
      const x = g.armL - 5;
      const y = g.armY - 4;
      px(ctx, x, y, P.ink, 5, 8);
      px(ctx, x + 1, y + 1, tick & 1 ? P.screenGlow : '#b9f3dd', 3, 2);
      px(ctx, x + 1, y + 4, P.metal, 1, 1);
      px(ctx, x + 3, y + 4, P.metal, 1, 1);
      px(ctx, x + 1, y + 6, P.metal, 1, 1);
      px(ctx, x + 3, y + 6, P.metal, 1, 1);
      px(ctx, x + 1, y - 1, P.white, 3, 1); // papelzinho
      break;
    }
    case 'gorro': {
      px(ctx, bx + 1, top - 3, P.red, bw - 2, 3);
      px(ctx, bx + 3, top - 4, P.red, bw - 6, 1);
      px(ctx, bx - 1, top, P.white, bw + 2, 2);
      px(ctx, mid, top - 6, P.white, 2, 2);
      break;
    }
    case 'chapeu-festa': {
      const y = top - 9;
      for (let i = 0; i < 9; i++) {
        const half = Math.floor(i / 2);
        px(ctx, mid - half, y + i, i % 3 === 0 ? P.mustard : '#7a5cff', half * 2 + 2, 1);
      }
      px(ctx, mid, y - 2, P.mint, 2, 2);
      break;
    }
    case 'cartola': {
      const y = top - 8;
      px(ctx, mid - 3, y, P.black, 8, 8);
      px(ctx, mid - 3, y + 5, P.red, 8, 1);
      px(ctx, mid - 6, y + 8, P.black, 14, 1);
      px(ctx, mid - 2, y + 1, P.inkSoft, 1, 3);
      break;
    }
    case 'boina': {
      px(ctx, bx, top - 2, '#2b2b45', bw - 1, 2);
      px(ctx, bx + 2, top - 3, '#2b2b45', bw - 6, 1);
      px(ctx, bx - 1, top, '#22223a', bw - 2, 1);
      px(ctx, mid - 1, top - 4, '#2b2b45', 1, 1);
      break;
    }
    case 'bone': {
      px(ctx, bx + 1, top - 3, P.mintDark, bw - 2, 3);
      px(ctx, bx + 3, top - 4, P.mintDark, bw - 6, 1);
      px(ctx, bx, top, P.mintDark, bw - 2, 1);
      px(ctx, mid + 2, top, '#237a58', Math.floor(bw / 2) + 2, 1);
      px(ctx, mid, top - 3, P.white, 2, 1);
      break;
    }
    case 'pijama': {
      // gorro de dormir: azul-claro listrado, caído para o lado, com pompom
      const c1 = '#9cc7ef';
      const c2 = '#f3ecdd';
      px(ctx, bx, top - 2, c1, bw, 2);
      px(ctx, bx - 1, top, c2, bw + 2, 1);
      px(ctx, bx + 2, top - 3, c2, bw - 3, 1);
      px(ctx, bx + 4, top - 4, c1, bw - 5, 1);
      px(ctx, right - 2, top - 5, c2, 3, 1);
      px(ctx, right, top - 4, c1, 2, 1);
      px(ctx, right + 1, top - 3, c1, 2, 2);
      px(ctx, right + 2, top - 1, c2, 2, 2);
      px(ctx, right + 2, top - 1, P.white, 1, 1);
      break;
    }
    case 'coroa': {
      const y = top - 5;
      px(ctx, bx + 2, y + 2, P.mustard, bw - 4, 3);
      px(ctx, bx + 2, y, P.mustard, 1, 2);
      px(ctx, mid, y - 1, P.mustard, 2, 3);
      px(ctx, right - 2, y, P.mustard, 1, 2);
      px(ctx, mid - 3, y + 3, P.red, 1, 1);
      px(ctx, mid + 4, y + 3, P.mint, 1, 1);
      px(ctx, bx + 2, y + 4, P.mustardDark, bw - 4, 1);
      break;
    }
    default:
      break;
  }
}

/**
 * Só o chapéu (fantasia da cabeça), recortado do claudinho de pé: para o chapéu no ponteiro e caído no chão.
 * O recorte vai de `left` a `right` e de `up` a `down` de {@link HAT_BOX} (em volta dos pés e da linha de cima
 * da cabeça); desenhe em (x + left, yDaAba - down - up), onde `yDaAba` é a última linha do chapéu.
 */
export function hatSprite(costume: string, tick = 0): HTMLCanvasElement | null {
  const b = HAT_BOX[costume];
  if (!b) return null;
  const key = `hat|${costume}|${tick & 1}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // a geometria do claudinho de pé, desenhado num rascunho que é jogado fora
  const [, scratch] = canvas(SPRITE_W, SPRITE_H);
  const g = drawBody(scratch, FULL, { pose: 'stand', facing: 0, blink: false, squash: 0, bob: 0, agent: false });
  const [c, ctx] = canvas(b.right - b.left + 1, b.up + b.down + 1);
  ctx.translate(-(ANCHOR_X + b.left), -(g.top - b.up));
  drawCostume(ctx, costume, g, tick, false);
  cache.set(key, c);
  return c;
}

/** Coraçãozinho de carinho, 7x6 (vermelho com brilho e contorno). */
export function heartSprite(): HTMLCanvasElement {
  const hit = cache.get('heart');
  if (hit) return hit;
  const rows = ['.kk.kk.', 'krrkrrk', 'krwrrrk', '.krrrk.', '..krk..', '...k...'];
  const col: Record<string, string> = { k: P.ink, r: P.red, w: P.cheek };
  const [c, ctx] = canvas(7, 6);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (col[row[x]]) px(ctx, x, y, col[row[x]]);
  });
  cache.set('heart', c);
  return c;
}

/** Xicrinha de café com um coração no vapor, 9x9 (quando a sala não tem cafeteira). */
export function cupSprite(): HTMLCanvasElement {
  const hit = cache.get('cup');
  if (hit) return hit;
  const rows = ['..r.r....', '.rrrrr...', '..rrr....', '...r.....', 'kkkkkk...', 'kwwwwkkk.', 'kwbbwk.k.', 'kwwwwkkk.', '.kkkk....'];
  const col: Record<string, string> = { k: P.ink, r: P.red, w: P.white, b: '#6b3f22' };
  const [c, ctx] = canvas(9, 9);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (col[row[x]]) px(ctx, x, y, col[row[x]]);
  });
  cache.set('cup', c);
  return c;
}

// ---------------------------------------------------------------------------
// Agente secreto em miniatura (subagente)

/**
 * `flustered`: no colo de alguém. Pernas penduradas balançando, óculos tortos, uma gota de suor e o braço
 * do walkie-talkie abanando lá no alto (o quadro alterna tudo junto).
 */
export function miniAgent(frame: number, facing: Facing, squash: Squash = 0, flustered = false, angry = false): HTMLCanvasElement {
  const pose: Pose = flustered ? (frame & 1 ? 'dangle1' : 'dangle0') : (['walk0', 'walk1', 'walk2', 'walk3'] as const)[frame & 3];
  const key = `mini|${pose}|${facing}|${squash}|${flustered ? 1 : 0}|${angry ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = canvas(MINI_W, MINI_H);
  const g = drawBody(ctx, MINI, { pose, facing, blink: false, squash, bob: frame, agent: true, wave: flustered ? frame & 1 : undefined, angry });
  // bravo, os óculos ficam retos (nada de aflito) e o feltro vermelho aparece em volta
  drawAgentOutfit(ctx, g, pose, flustered && !angry);
  drawWalkie(ctx, g, frame, flustered ? g.dr : 0);
  if (flustered && !angry) {
    // gota de suor escorrendo do lado esquerdo da cabeça
    const sx = g.bx - 2;
    const sy = g.by - 2 + (frame & 1);
    px(ctx, sx, sy, P.sweatHi, 1, 1);
    px(ctx, sx, sy + 1, P.sweat, 1, 1);
  }
  cache.set(key, c);
  return c;
}

/** Retrato grande para a gaveta (canvas na escala pedida). */
export function portrait(costume: string, scale: number, state: string): HTMLCanvasElement {
  const pose: Pose = state === 'DUVIDA' ? 'wave0' : 'stand';
  const sprite = claudinho({ pose, facing: 0, blink: false, costume, tick: 0 });
  const [c, ctx] = canvas(SPRITE_W * scale, SPRITE_H * scale);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite, 0, 0, SPRITE_W * scale, SPRITE_H * scale);
  return c;
}

// ---------------------------------------------------------------------------
// Ícones de atividade (7x7) que aparecem num balãozinho sobre a cabeça.

const ICON_COLORS: Record<string, string> = {
  k: P.ink, y: P.mustard, p: P.cheek, w: P.white, g: P.mint, r: P.red, o: '#ff9b3d',
  m: P.metal, b: '#8a5a36', u: '#4f8fd6', d: P.deskEdge,
};

const ICONS: Record<string, string[][]> = {
  editando: [[
    '.....kk', '....kyk', '...kyk.', '..kyk..', '.kyk...', 'kpk....', 'kk.....',
  ]],
  // livro e lupa, alternando
  lendo: [[
    '.......', 'kkk.kkk', 'kwwkwwk', 'kwwkwwk', 'kwwkwwk', 'kkkkkkk', '.......',
  ], [
    '.kkk...', 'kwwuk..', 'kwuuk..', 'kuuuk..', '.kkkb..', '....bb.', '.....bb',
  ]],
  terminal: [[
    'kkkkkkk', 'kgkkkkk', 'kkgkkkk', 'kgkkkkk', 'kkkkggk', 'kkkkkkk', '.......',
  ], [
    'kkkkkkk', 'kgkkkkk', 'kkgkkkk', 'kgkkkkk', 'kkkkkkk', 'kkkkkkk', '.......',
  ]],
  testes: [[
    '.g...w.', '..kkk..', '...k...', '..kgk..', '.kgwgk.', 'kgggggk', 'kkkkkkk',
  ], [
    '...w.g.', '..kkk..', '...k...', '..kwk..', '.kgggk.', 'kggwggk', 'kkkkkkk',
  ]],
  commit: [[
    '..kkk..', '..kdk..', '..kdk..', '.kkkkk.', 'kdddddk', 'kkkkkkk', 'r.r.r.r',
  ], [
    '.......', '..kkk..', '..kdk..', '..kdk..', '.kkkkk.', 'kdddddk', 'rkrkrkr',
  ]],
  push: [[
    '...w...', '..wuw..', '..www..', '..wrw..', '.rwwwr.', '.r.o.r.', '...y...',
  ], [
    '...w...', '..wuw..', '..www..', '..wrw..', '.rwwwr.', '.r.y.r.', '...o...',
  ]],
  build: [[
    '.kkkk..', '.kmmmk.', '.kkkk..', '...b...', '...b...', '...b...', '...b...',
  ], [
    '.......', '.kkkk..', '.kmmmk.', '.kkkk..', '...b...', '...b...', '...b...',
  ]],
  web: [[
    '..kkk..', '.kuggk.', 'kugguuk', 'kuuuggk', 'kgguuuk', '.kuguk.', '..kkk..',
  ], [
    '..kkk..', '.kguuk.', 'kgguuuk', 'kuguuuk', 'kuuuggk', '.kgguk.', '..kkk..',
  ]],
  esperando: [[
    'kkkkkkk', '.kyyyk.', '..kyk..', '...k...', '..k.k..', '.k...k.', 'kkkkkkk',
  ], [
    'kkkkkkk', '.k...k.', '..kyk..', '...y...', '..kyk..', '.kyyyk.', 'kkkkkkk',
  ]],
  agentes: [[
    '...kk..', '...k.k.', '...k...', '...k...', '.kkk...', 'kkkk...', '.kk....',
  ], [
    '..kk...', '..k.k..', '..k....', '..k....', 'kkk....', 'kkk....', '.......',
  ]],
  pensando: [[
    '.......', '.......', '.......', 'k.k.k..', '.......', '.......', '.......',
  ], [
    '.......', '.......', '.......', 'k.k....', '.......', '.......', '.......',
  ]],
  outra: [[
    '..kkk..', '.k...k.', '....k..', '...k...', '...k...', '.......', '...k...',
  ]],
};

/** Balão 11x13 com o ícone da atividade (quadro alterna a cada ~0,4 s). */
export function activityBubble(kind: string, frame: number): HTMLCanvasElement {
  const frames = ICONS[kind] ?? ICONS.outra;
  const f = frames[frame % frames.length];
  const key = `icon|${kind}|${frame % frames.length}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, ctx] = canvas(11, 13);
  px(ctx, 1, 0, P.ink, 9, 1);
  px(ctx, 1, 10, P.ink, 9, 1);
  px(ctx, 0, 1, P.ink, 1, 9);
  px(ctx, 10, 1, P.ink, 1, 9);
  px(ctx, 1, 1, P.paper, 9, 9);
  px(ctx, 4, 11, P.ink, 3, 1);
  px(ctx, 5, 12, P.ink, 1, 1);
  px(ctx, 5, 10, P.paper, 1, 1);
  f.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = ICON_COLORS[row[x]];
      if (col) px(ctx, 2 + x, 2 + y, col);
    }
  });
  cache.set(key, c);
  return c;
}

/** Balão grande de dúvida: "?" mostarda num balão branco. */
export function doubtBubble(): HTMLCanvasElement {
  const hit = cache.get('doubt');
  if (hit) return hit;
  const [c, ctx] = canvas(15, 17);
  px(ctx, 2, 0, P.ink, 11, 1);
  px(ctx, 2, 14, P.ink, 11, 1);
  px(ctx, 0, 2, P.ink, 1, 11);
  px(ctx, 14, 2, P.ink, 1, 11);
  px(ctx, 1, 1, P.ink, 1, 1);
  px(ctx, 13, 1, P.ink, 1, 1);
  px(ctx, 1, 13, P.ink, 1, 1);
  px(ctx, 13, 13, P.ink, 1, 1);
  px(ctx, 1, 2, P.white, 13, 11);
  px(ctx, 2, 1, P.white, 11, 13);
  px(ctx, 5, 15, P.ink, 3, 1);
  px(ctx, 6, 16, P.ink, 1, 1);
  px(ctx, 6, 14, P.white, 1, 1);
  const q = ['.yyyy.', 'yy..yy', '....yy', '...yy.', '..yy..', '......', '..yy..'];
  q.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === 'y') px(ctx, 4 + x, 3 + y, P.mustardDark);
  });
  q.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === 'y' && (x + y) % 3 !== 0) px(ctx, 4 + x, 3 + y, P.mustard);
  });
  cache.set('doubt', c);
  return c;
}

/**
 * Veia de raiva de anime (quatro arquinhos com a barriga para o meio), vermelha com contorno escuro, 11x11.
 * Quadro 1 é a veia "pulsando" (encolhida).
 */
export function angerMark(frame: number): HTMLCanvasElement {
  const f = frame & 1;
  const key = `vein|${f}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const shape = f
    ? ['.r.r.', 'rr.rr', '.....', 'rr.rr', '.r.r.']
    : ['..r.r..', '..r.r..', 'rr...rr', '.......', 'rr...rr', '..r.r..', '..r.r..'];
  const [c, ctx] = canvas(11, 11);
  const o = Math.floor((11 - shape.length) / 2);
  const on = (x: number, y: number) => shape[y - o]?.[x - o] === 'r';
  // contorno: toda casa vazia encostada num pixel da veia
  for (let y = 0; y < 11; y++) {
    for (let x = 0; x < 11; x++) {
      if (on(x, y)) continue;
      if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) px(ctx, x, y, P.ink);
    }
  }
  for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) if (on(x, y)) px(ctx, x, y, P.vein);
  cache.set(key, c);
  return c;
}

/** Balãozinho de susto: "!" mostarda num balão branco, 9x13. */
export function exclaimBubble(): HTMLCanvasElement {
  const hit = cache.get('exclaim');
  if (hit) return hit;
  const [c, ctx] = canvas(9, 13);
  px(ctx, 1, 0, P.ink, 7, 1);
  px(ctx, 1, 10, P.ink, 7, 1);
  px(ctx, 0, 1, P.ink, 1, 9);
  px(ctx, 8, 1, P.ink, 1, 9);
  px(ctx, 1, 1, P.white, 7, 9);
  px(ctx, 3, 11, P.ink, 2, 1);
  px(ctx, 3, 12, P.ink, 1, 1);
  px(ctx, 3, 10, P.white, 2, 1);
  px(ctx, 3, 2, P.mustardDark, 3, 5);
  px(ctx, 4, 2, P.mustard, 1, 4);
  px(ctx, 3, 8, P.mustardDark, 3, 1);
  cache.set('exclaim', c);
  return c;
}

const CURSE = '#@!';
/** Balãozinho de xingamento: "#@!" vermelho num balão branco. */
export function angryBubble(): HTMLCanvasElement {
  const hit = cache.get('curse');
  if (hit) return hit;
  const tw = measure(CURSE);
  const w = tw + 4;
  const h = 11;
  const [c, ctx] = canvas(w, h + 3);
  px(ctx, 1, 0, P.ink, w - 2, 1);
  px(ctx, 1, h - 1, P.ink, w - 2, 1);
  px(ctx, 0, 1, P.ink, 1, h - 2);
  px(ctx, w - 1, 1, P.ink, 1, h - 2);
  px(ctx, 1, 1, P.white, w - 2, h - 2);
  // rabicho para baixo e à esquerda (aponta para a cabeça)
  px(ctx, 3, h - 1, P.white, 2, 1);
  px(ctx, 2, h, P.ink, 1, 2);
  px(ctx, 3, h, P.white, 1, 1);
  px(ctx, 4, h, P.ink, 1, 1);
  px(ctx, 3, h + 1, P.ink, 1, 1);
  px(ctx, 2, h + 2, P.ink, 1, 1);
  drawText(ctx, CURSE, 2, 0, P.red); // a fonte desenha da linha 2 à 8
  cache.set('curse', c);
  return c;
}

/** Balãozinho com texto curto (minúsculo da fonte da sala), rabicho embaixo à esquerda. */
function textBubble(key: string, text: string, color: string): HTMLCanvasElement {
  const hit = cache.get(key);
  if (hit) return hit;
  const tw = measure(text);
  const w = tw + 4;
  const h = 11;
  const [c, ctx] = canvas(w, h + 3);
  px(ctx, 1, 0, P.ink, w - 2, 1);
  px(ctx, 1, h - 1, P.ink, w - 2, 1);
  px(ctx, 0, 1, P.ink, 1, h - 2);
  px(ctx, w - 1, 1, P.ink, 1, h - 2);
  px(ctx, 1, 1, P.white, w - 2, h - 2);
  px(ctx, 3, h - 1, P.white, 2, 1);
  px(ctx, 2, h, P.ink, 1, 2);
  px(ctx, 3, h, P.white, 1, 1);
  px(ctx, 4, h, P.ink, 1, 1);
  px(ctx, 3, h + 1, P.ink, 1, 1);
  px(ctx, 2, h + 2, P.ink, 1, 1);
  drawText(ctx, text, 2, 0, color);
  cache.set(key, c);
  return c;
}

/** Reticências da conversa do fim do expediente. */
export function papoBubble(): HTMLCanvasElement {
  const hit = cache.get('papo');
  if (hit) return hit;
  const [c, ctx] = canvas(11, 9);
  px(ctx, 1, 0, P.ink, 9, 1);
  px(ctx, 1, 6, P.ink, 9, 1);
  px(ctx, 0, 1, P.ink, 1, 5);
  px(ctx, 10, 1, P.ink, 1, 5);
  px(ctx, 1, 1, P.white, 9, 5);
  for (const x of [2, 5, 8]) px(ctx, x, 3, P.inkSoft, 1, 1);
  px(ctx, 2, 6, P.white, 2, 1);
  px(ctx, 2, 7, P.ink, 1, 1);
  px(ctx, 4, 7, P.ink, 1, 1);
  px(ctx, 2, 8, P.ink, 1, 1);
  cache.set('papo', c);
  return c;
}

/** Envelopinho fechado (9×7), com o selo vermelho: resposta da sala esperando na fila. */
export function envelopeSprite(): HTMLCanvasElement {
  const hit = cache.get('envelope');
  if (hit) return hit;
  const [c, ctx] = canvas(9, 7);
  px(ctx, 0, 0, P.ink, 9, 7);
  px(ctx, 1, 1, P.paper, 7, 5);
  // aba em V
  px(ctx, 1, 1, '#d9cdb4', 7, 1);
  px(ctx, 2, 2, '#d9cdb4', 1, 1);
  px(ctx, 6, 2, '#d9cdb4', 1, 1);
  px(ctx, 3, 3, '#d9cdb4', 1, 1);
  px(ctx, 5, 3, '#d9cdb4', 1, 1);
  px(ctx, 4, 3, P.red, 1, 2);
  cache.set('envelope', c);
  return c;
}
