// O gato da sala: passeia pelo chão, deita na mesa de quem está de folga, derruba um papel da pilhinha,
// dorme no sofá e às vezes senta na janela. Clique: ronrona. Dá para pegar no colo e soltar como os
// claudinhos (a mesma física de colo e queda de drag.ts); arrastado demais, fica de pelo arrepiado.
// Só enfeite: nada disto mexe em sessão, servidor ou ponte. A máquina de estados é pura (testada em
// test/brincadeiras.test.ts); o desenho fica em desenharGato.

import type { Desk, Layout, Pt } from './room.ts';
import { pilhinhaDe } from './room.ts';
import {
  CALM_TEMPER, LIFT_TIME, clampDrop, dropLift, dropSquash, dropTotal, fallTime, holdLift, isAngry, temperDrop, type FallSpec, type Temper,
} from './drag.ts';
import { mapaDePixels } from './pixel.ts';
import { P } from './palette.ts';

/** O gato sobe menos que um claudinho e cai rapidinho (cai de pé). */
export const GATO_FALL: FallSpec = { lift: 7, fall: 0.2 };
const VELOCIDADE = 30;
const PULO_S = 0.35;
const PULO_ALTURA = 8;
/** Ronronar dura isto (s). */
export const RONRONA_S = 2.2;

export type PoseGato = 'anda0' | 'anda1' | 'sentado' | 'deitado' | 'dorme' | 'colo' | 'arrepiado';

/** O que o gato resolve fazer a seguir. */
export type Atividade =
  | { tipo: 'passear'; alvo: Pt }
  | { tipo: 'sentar' }
  | { tipo: 'mesa'; mesa: number }
  | { tipo: 'derrubar'; mesa: number }
  | { tipo: 'sofa'; alvo: Pt }
  | { tipo: 'janela' }
  | { tipo: 'bola'; alvo: Pt };

/** O que a sala oferece agora para o gato escolher. */
export interface OpcoesDoGato {
  /** mesas cujo dono está de folga (longe da mesa) */
  mesasDeFolga: readonly number[];
  /** mesas com pilhinha de papel (e dono longe) */
  mesasComPapel: readonly number[];
  sofa: Pt | null;
  janela: boolean;
  pontoLivre: () => Pt;
}

/** Pesos de cada atividade (as que não dá para fazer agora saem do sorteio). */
export const PESOS = { passear: 30, sentar: 15, mesa: 20, derrubar: 12, sofa: 14, janela: 9 } as const;

/** Sorteia a próxima atividade entre as possíveis (`rand` de 0 a 1). */
export function escolherAtividade(o: OpcoesDoGato, rand: () => number): Atividade {
  const lista: Array<[number, () => Atividade]> = [
    [PESOS.passear, () => ({ tipo: 'passear', alvo: o.pontoLivre() })],
    [PESOS.sentar, () => ({ tipo: 'sentar' })],
  ];
  const um = <T>(l: readonly T[]) => l[Math.min(l.length - 1, Math.floor(rand() * l.length))];
  if (o.mesasDeFolga.length) lista.push([PESOS.mesa, () => ({ tipo: 'mesa', mesa: um(o.mesasDeFolga) })]);
  if (o.mesasComPapel.length) lista.push([PESOS.derrubar, () => ({ tipo: 'derrubar', mesa: um(o.mesasComPapel) })]);
  if (o.sofa) lista.push([PESOS.sofa, () => ({ tipo: 'sofa', alvo: o.sofa! })]);
  if (o.janela) lista.push([PESOS.janela, () => ({ tipo: 'janela' })]);
  const total = lista.reduce((s, [p]) => s + p, 0);
  let r = rand() * total;
  for (const [p, f] of lista) {
    if (r < p) return f();
    r -= p;
  }
  return lista[0][1]();
}

/** Lugar alto onde o gato fica (mesa, janela, sofá): onde aparece e em que profundidade é desenhado. */
export interface Poleiro {
  x: number;
  y: number;
  /** y usado na ordem de desenho */
  fundo: number;
}

export function poleiroDaMesa(d: Desk, papel = false): Poleiro {
  // em cima do teclado (no meio da mesa) ou ao lado da pilhinha
  const x = papel ? pilhinhaDe(d).x - 3 : d.cx;
  return { x, y: d.top + 25, fundo: d.baseline + 0.5 };
}

export function poleiroDaJanela(l: Layout): Poleiro | null {
  const w = l.window;
  if (!w) return null;
  return { x: w.x + Math.round(w.w * 0.7), y: w.y + w.h + 1, fundo: l.wallH - 1 };
}

/** Onde fica de pé, no chão, antes de pular para a janela. */
export function chaoDaJanela(l: Layout): Pt | null {
  const s = l.spots.find((p) => p.kind === 'janela');
  return s ? { x: s.x + 10, y: s.y } : null;
}

/** O lugar do sofá do gato: a ponta do sofá (o último assento). */
export function lugarNoSofa(l: Layout): Pt | null {
  const s = l.spots.filter((p) => p.kind === 'sofa' && p.facing === 0);
  return s.length ? { x: s[s.length - 1].x, y: s[s.length - 1].y } : null;
}

export type FaseGato = 'pensando' | 'indo' | 'pulando' | 'ficando' | 'colo' | 'caindo' | 'parado';

/** O que o gato precisa saber da sala a cada passo. */
export interface ArredoresDoGato {
  layout: Layout;
  calm: boolean;
  rand: () => number;
  opcoes: () => OpcoesDoGato;
  /** a mesa `i` continua sem o dono sentado */
  mesaLivre: (i: number) => boolean;
  /** o gato derrubou um papel da pilhinha da mesa `i` */
  derrubou?: (i: number, de: Pt, para: Pt) => void;
}

export class Gato {
  x: number;
  y: number;
  facing: 1 | -1 = 1;
  pose: PoseGato = 'sentado';
  fase: FaseGato = 'pensando';
  atividade: Atividade | null = null;
  path: Pt[] = [];
  /** em cima de uma mesa, da janela ou do sofá */
  poleiro: Poleiro | null = null;
  mesa: number | null = null;
  timer = 1;
  t = 0;
  temper: Temper = CALM_TEMPER;
  ronronaAte = -1;
  arrepiadoAte = -1;
  /** pulo: de onde, para onde e quanto já foi */
  pulo: { de: Pt; para: Pt; k: number; poleiro: Poleiro | null } | null = null;
  heldT = 0;
  dropT = -1;
  dropFrom = 0;
  /** já derrubou o papel desta visita à mesa */
  derrubouAqui = false;

  constructor(at: Pt) {
    this.x = at.x;
    this.y = at.y;
  }

  /** de pelo arrepiado (bravo de tanto colo, ou incomodado por um agente secreto) */
  get bravo(): boolean {
    return isAngry(this.temper, this.t * 1000) || this.t < this.arrepiadoAte;
  }

  /** À toa no chão (nem no colo, nem caindo, nem num poleiro, nem atrás da bolinha): dá para ir até ele. */
  get noChao(): boolean {
    if (this.fase === 'colo' || this.fase === 'caindo' || this.pulo || this.poleiro) return false;
    return this.atividade?.tipo !== 'bola';
  }

  /** Fica sentado onde está por `s` segundos (alguém veio fazer carinho ou incomodar). */
  esperar(s: number, olhar?: Pt): void {
    if (this.fase === 'colo' || this.fase === 'caindo') return;
    if (olhar && Math.abs(olhar.x - this.x) > 1) this.facing = olhar.x > this.x ? 1 : -1;
    if (this.fase === 'parado') return;
    if (this.pulo || this.poleiro) return;
    this.path = [];
    this.atividade = { tipo: 'sentar' };
    this.fase = 'ficando';
    this.timer = Math.max(this.timer, s);
  }

  /** Pelo arrepiado por `s` segundos (pose e pressa de bravo). */
  arrepiar(s: number): void {
    this.arrepiadoAte = this.t + s;
  }

  /** Foge (de pelo arrepiado, rápido) para `para`. Movimento reduzido: fica onde está. */
  fugir(l: Layout, para: Pt, calm: boolean): void {
    if (calm || this.fase === 'colo' || this.fase === 'caindo' || this.fase === 'parado' || this.pulo || this.poleiro) return;
    this.comecar({ tipo: 'passear', alvo: para }, { layout: l, calm, rand: () => 0.5, opcoes: () => ({ mesasDeFolga: [], mesasComPapel: [], sofa: null, janela: false, pontoLivre: () => para }), mesaLivre: () => false });
  }

  get ronronando(): boolean {
    return this.t < this.ronronaAte;
  }

  get noColo(): boolean {
    return this.fase === 'colo';
  }

  /** Altura do colo, da queda ou do pulo. */
  get lift(): number {
    if (this.fase === 'colo') return holdLift(this.heldT, GATO_FALL);
    if (this.fase === 'caindo') return dropLift(this.dropT, this.dropFrom, GATO_FALL);
    if (this.pulo) return Math.round(Math.sin(this.pulo.k * Math.PI) * PULO_ALTURA);
    return 0;
  }

  /** -1 esticado, 1 achatado (pouso), 0 normal. */
  get squash(): -1 | 0 | 1 {
    return this.fase === 'caindo' ? dropSquash(this.dropT, this.dropFrom, GATO_FALL) : 0;
  }

  /** Onde é desenhado agora (no chão, num poleiro ou no meio do pulo). */
  get desenhoEm(): Pt {
    if (this.pulo) {
      const { de, para, k } = this.pulo;
      return { x: de.x + (para.x - de.x) * k, y: de.y + (para.y - de.y) * k };
    }
    return this.poleiro ? { x: this.poleiro.x, y: this.poleiro.y } : { x: this.x, y: this.y };
  }

  /** y da ordem de desenho. */
  get fundo(): number {
    if (this.pulo) return Math.max(this.pulo.poleiro?.fundo ?? 0, this.y);
    return this.poleiro ? this.poleiro.fundo : this.y;
  }

  /** Movimento reduzido: fica parado num lugar (de preferência dormindo no sofá). */
  aquietar(l: Layout): void {
    this.path = [];
    this.pulo = null;
    this.atividade = null;
    this.fase = 'parado';
    const sofa = lugarNoSofa(l);
    if (sofa) {
      this.x = sofa.x;
      this.y = sofa.y + 4;
      this.poleiro = { x: sofa.x, y: sofa.y - 2, fundo: sofa.y + 1 };
      this.pose = 'dorme';
    } else {
      this.poleiro = null;
      this.pose = 'sentado';
    }
  }

  /** A sala mudou de tamanho: desce de onde estava e recomeça. */
  setLayout(l: Layout, calm: boolean): void {
    const at = clampDrop(l, this.x, this.y);
    this.x = at.x;
    this.y = at.y;
    this.poleiro = null;
    this.pulo = null;
    this.path = [];
    this.mesa = null;
    if (this.fase === 'colo') return;
    this.fase = 'pensando';
    this.timer = 0.5;
    if (calm) this.aquietar(l);
  }

  /** Clique: ronrona (corações, e o pelo assenta). */
  ronronar(calm: boolean): { coracoes: boolean } {
    this.ronronaAte = this.t + RONRONA_S;
    this.temper = CALM_TEMPER;
    return { coracoes: !calm };
  }

  pegar(calm: boolean): void {
    this.path = [];
    this.pulo = null;
    this.poleiro = null;
    this.mesa = null;
    this.atividade = null;
    this.fase = 'colo';
    this.heldT = calm ? LIFT_TIME : 0;
  }

  segurarEm(l: Layout, x: number, y: number): void {
    const nx = Math.min(Math.max(x, 6), l.W - 6);
    const ny = Math.min(Math.max(y, l.wallH + 4), l.H - 4);
    if (Math.abs(nx - this.x) > 0.5) this.facing = nx > this.x ? 1 : -1;
    this.x = nx;
    this.y = ny;
  }

  /** Solta: cai no chão livre mais perto; devolve true quando já pousou (movimento reduzido). */
  soltar(l: Layout, x: number, y: number, calm: boolean): boolean {
    if (this.fase !== 'colo') return false;
    this.temper = temperDrop(this.temper, this.t * 1000);
    const at = clampDrop(l, x, y);
    this.x = at.x;
    this.y = at.y;
    this.dropFrom = this.lift;
    if (calm || fallTime(this.dropFrom, GATO_FALL) === 0) {
      this.pousou(calm, l);
      return true;
    }
    this.fase = 'caindo';
    this.dropT = 0;
    return false;
  }

  private pousou(calm: boolean, l: Layout): void {
    this.dropT = -1;
    if (calm) {
      this.fase = 'parado';
      this.poleiro = null;
      this.pose = 'sentado';
      void l;
      return;
    }
    this.fase = 'ficando';
    this.atividade = { tipo: 'sentar' };
    this.timer = 1.5;
  }

  /** Corre atrás da bolinha (só se está à toa no chão). */
  perseguir(l: Layout, alvo: Pt): boolean {
    if (this.fase === 'colo' || this.fase === 'caindo' || this.fase === 'parado' || this.pulo || this.poleiro) return false;
    if (this.atividade && this.atividade.tipo !== 'passear' && this.atividade.tipo !== 'sentar' && this.atividade.tipo !== 'bola') return false;
    this.atividade = { tipo: 'bola', alvo };
    this.ir(l, alvo);
    return true;
  }

  private ir(l: Layout, alvo: Pt): void {
    this.path = l.grid.path({ x: this.x, y: this.y }, alvo);
    this.fase = 'indo';
  }

  private pular(para: Pt, poleiro: Poleiro | null): void {
    const de = this.desenhoEm;
    if (Math.abs(para.x - de.x) > 0.5) this.facing = para.x > de.x ? 1 : -1;
    this.pulo = { de, para, k: 0, poleiro };
    this.fase = 'pulando';
  }

  /** Um passo da simulação. Devolve 'pousou' no instante em que toca o chão depois de solto. */
  step(dt: number, e: ArredoresDoGato): 'pousou' | null {
    this.t += dt;
    const l = e.layout;
    if (this.fase === 'colo') {
      this.heldT += dt;
      this.pose = this.bravo ? 'arrepiado' : 'colo';
      return null;
    }
    if (this.fase === 'caindo') {
      const antes = this.dropT;
      this.dropT += dt;
      const T = fallTime(this.dropFrom, GATO_FALL);
      this.pose = this.dropT < T ? 'colo' : 'sentado';
      let ev: 'pousou' | null = null;
      if (antes < T && this.dropT >= T) ev = 'pousou';
      if (this.dropT >= dropTotal(this.dropFrom, GATO_FALL)) this.pousou(e.calm, l);
      return ev;
    }
    if (this.fase === 'parado') {
      if (this.bravo) this.pose = 'arrepiado';
      else if (this.pose === 'arrepiado' || this.pose === 'colo' || this.pose.startsWith('anda')) this.pose = 'sentado';
      return null;
    }
    // o dono voltou para a mesa: desce dela
    if (this.mesa !== null && !this.pulo && this.poleiro && !e.mesaLivre(this.mesa)) {
      this.descer(l);
      return null;
    }
    if (this.fase === 'pulando' && this.pulo) {
      this.pulo.k = Math.min(1, this.pulo.k + dt / PULO_S);
      this.pose = 'anda1';
      if (this.pulo.k >= 1) {
        const p = this.pulo;
        this.pulo = null;
        this.poleiro = p.poleiro;
        if (!p.poleiro) {
          this.x = p.para.x;
          this.y = p.para.y;
          this.mesa = null;
        }
        this.chegou(e);
      }
      return null;
    }
    if (this.fase === 'indo') {
      if (this.andar(dt)) {
        this.pose = Math.floor(this.t * 8) % 2 ? 'anda1' : 'anda0';
        return null;
      }
      this.aoChegarNoChao(e);
      return null;
    }
    if (this.fase === 'ficando') {
      this.timer -= dt;
      this.poseDoLugar();
      const a = this.atividade;
      // derrubando: na metade do tempo, uma patada na pilhinha
      if (a?.tipo === 'derrubar' && this.poleiro && !this.derrubouAqui && this.timer < 1.2) {
        this.derrubouAqui = true;
        const d = l.desks[a.mesa];
        if (d) {
          const de = pilhinhaDe(d);
          e.derrubou?.(a.mesa, de, { x: de.x + 6, y: d.top + 38 });
        }
      }
      if (this.timer <= 0) {
        if (this.poleiro) this.descer(l);
        else this.fase = 'pensando';
      }
      return null;
    }
    // pensando: escolhe a próxima coisa
    this.pose = this.bravo ? 'arrepiado' : 'sentado';
    this.timer -= dt;
    if (this.timer > 0) return null;
    this.comecar(e.calm ? { tipo: 'sentar' } : escolherAtividade(e.opcoes(), e.rand), e);
    return null;
  }

  private poseDoLugar(): void {
    if (this.bravo) {
      this.pose = 'arrepiado';
      return;
    }
    const a = this.atividade;
    if (a?.tipo === 'sofa') this.pose = 'dorme';
    else if (a?.tipo === 'mesa') this.pose = this.timer > 6 ? 'deitado' : 'dorme';
    else this.pose = 'sentado';
  }

  /** Começa uma atividade (exportado para os testes forçarem uma escolha). */
  comecar(a: Atividade, e: ArredoresDoGato): void {
    const l = e.layout;
    this.atividade = a;
    this.derrubouAqui = false;
    switch (a.tipo) {
      case 'passear':
      case 'bola':
      case 'sofa':
        this.ir(l, a.alvo);
        return;
      case 'mesa':
      case 'derrubar': {
        const d = l.desks[a.mesa];
        if (!d) break;
        this.ir(l, { x: d.cx + (a.tipo === 'derrubar' ? 8 : 0), y: d.front.y });
        return;
      }
      case 'janela': {
        const p = chaoDaJanela(l);
        if (!p) break;
        this.ir(l, p);
        return;
      }
    }
    this.fase = 'ficando';
    this.atividade = { tipo: 'sentar' };
    this.timer = 2 + e.rand() * 3;
  }

  /** Chegou ao ponto do chão da atividade: fica, ou pula para o poleiro. */
  private aoChegarNoChao(e: ArredoresDoGato): void {
    const l = e.layout;
    const a = this.atividade;
    if (a?.tipo === 'mesa' || a?.tipo === 'derrubar') {
      const d = l.desks[a.mesa];
      if (d && e.mesaLivre(a.mesa)) {
        this.mesa = a.mesa;
        const p = poleiroDaMesa(d, a.tipo === 'derrubar');
        this.pular(p, p);
        return;
      }
    }
    if (a?.tipo === 'janela') {
      const p = poleiroDaJanela(l);
      if (p) {
        this.pular(p, p);
        return;
      }
    }
    if (a?.tipo === 'sofa') {
      const p = { x: a.alvo.x, y: a.alvo.y - 2, fundo: a.alvo.y + 1 };
      this.pular(p, p);
      return;
    }
    this.chegou(e);
  }

  /** Pousou no lugar (ou só chegou andando): fica um tempo. */
  private chegou(e: ArredoresDoGato): void {
    const a = this.atividade;
    if (!this.poleiro && (a?.tipo === 'mesa' || a?.tipo === 'derrubar' || a?.tipo === 'janela' || a?.tipo === 'sofa')) {
      // desceu de um poleiro: volta a pensar
      this.fase = 'pensando';
      this.atividade = null;
      this.timer = 1 + e.rand() * 2;
      return;
    }
    this.fase = 'ficando';
    const tempo = { passear: 1.5, sentar: 4, mesa: 14, derrubar: 2.5, sofa: 20, janela: 10, bola: 1 } as const;
    this.timer = (a ? tempo[a.tipo] : 2) * (0.7 + e.rand() * 0.6);
    if (a?.tipo === 'derrubar') this.timer = 2.5;
  }

  private descer(l: Layout): void {
    const de = this.desenhoEm;
    const chao = clampDrop(l, this.x === de.x && this.y === de.y ? this.x : this.mesa !== null ? (l.desks[this.mesa]?.cx ?? this.x) : this.x, this.mesa !== null ? (l.desks[this.mesa]?.front.y ?? this.y) : this.y);
    this.pular(chao, null);
  }

  private andar(dt: number): boolean {
    if (!this.path.length) return false;
    const alvo = this.path[0];
    const dx = alvo.x - this.x;
    const dy = alvo.y - this.y;
    const d = Math.hypot(dx, dy);
    const sp = VELOCIDADE * (this.atividade?.tipo === 'bola' ? 1.8 : 1) * (this.bravo ? 1.6 : 1);
    if (d <= sp * dt) {
      this.x = alvo.x;
      this.y = alvo.y;
      this.path.shift();
    } else {
      this.x += (dx / d) * sp * dt;
      this.y += (dy / d) * sp * dt;
      if (Math.abs(dx) > 0.3) this.facing = dx > 0 ? 1 : -1;
    }
    return true;
  }
}

/** Caixa clicável do gato em volta de onde é desenhado (pés em x, y). */
export function noGato(g: Gato, x: number, y: number): boolean {
  const p = g.desenhoEm;
  const pes = p.y - g.lift;
  return Math.abs(x - p.x) <= 9 && y >= pes - 12 && y <= pes + 2;
}

// ---------------------------------------------------------------------------
// Desenho

const CORES: Record<string, string> = {
  k: P.ink,
  g: '#8c8794',
  d: '#615c6b',
  l: '#c9c4cf',
  e: '#8fe36b',
  n: '#f78f88',
  w: P.white,
};

// olhando para a direita; as outras direções são o espelho
const ANDA = [
  'k..........k..k.',
  'kk........kgkkgk',
  '.gk.......kggggk',
  '.kgkkkkkkkkegegk',
  '..kgdgdgdggkgnggk',
  '..kgggggggggkkkk.',
  '..kggggggggggk...',
  '..klllllllllk....',
  '...kkkkkkkkkk....',
];
const PERNAS0 = '...k.k.....k.k...';
const PERNAS1 = '....k.k...k.k....';

const POSES: Record<PoseGato, readonly string[]> = {
  anda0: [...ANDA, PERNAS0],
  anda1: [...ANDA, PERNAS1],
  sentado: [
    '...k..k..',
    '..kgkkgk.',
    '..kggggk.',
    '..kegegk.',
    '..kgnggk.',
    '..kkggkk.',
    '..kggggk.',
    '.kgdgdgk.',
    'kkglllgk.',
    'kgkllllgk',
    'kkkkkkkk.',
  ],
  deitado: [
    '..........k..k.',
    'kk........kgkkgk',
    'kgkkkkkkkkkggggk',
    '.kgdgdgdggkegegk',
    '.kgggggggggkgnggk',
    '..klllllllllkkkk',
    '...kkkkkkkkkk...',
  ],
  dorme: [
    '.....k..k....',
    '.kkkkgkkgk...',
    'kgdgdggggk...',
    'kggggkgkgk...',
    'kkgggggnggkk.',
    '.kgllllllgggk',
    '..kkkkkkkkkk.',
  ],
  colo: [
    '...k..k..',
    '..kgkkgk.',
    '..kggggk.',
    '..kwgwgk.',
    '..kgnggk.',
    '..kkggkk.',
    '.kkggggkk',
    'k.kgdgdk.k',
    '..klllgk.',
    '...kkkk..',
    '...k..k..',
    '...k..k..',
  ],
  arrepiado: [
    'k.k........k..k.',
    'kkk.k.k.k.kgkkgk',
    'kgkkkkkkkkkggggk',
    '.kgkdkdkdkkwgwgk',
    '.kgdgdgdgggkgnggk',
    '..kgggggggggkkkk.',
    '..kggggggggggk...',
    '..klllllllllk....',
    '...kkkkkkkkkk....',
    '...k.k.....k.k...',
  ],
};

export function spriteDoGato(pose: PoseGato, facing: 1 | -1): HTMLCanvasElement {
  return mapaDePixels(`gato-${pose}`, POSES[pose], CORES, facing < 0);
}

/** "rrr" de quem ronrona, num balãozinho. */
const RRR = ['.kkkkkkkkkkk.', 'kwwwwwwwwwwwk', 'kwkkwkkwkkwwk', 'kwkwwkwwkwwwk', 'kwkwwkwwkwwwk', 'kwwwwwwwwwwwk', '.kkkkkkkkkkk.', '...kk........', '..k..........'];
export function balaoRonrona(): HTMLCanvasElement {
  return mapaDePixels('gato-rrr', RRR, { k: P.ink, w: P.paper });
}

/** Desenha o gato (pés em x, y). */
export function desenharGato(ctx: CanvasRenderingContext2D, g: Gato, realce: boolean): void {
  const p = g.desenhoEm;
  const lift = g.lift;
  const img = spriteDoGato(g.pose, g.facing);
  // sombrinha no chão (fica no chão enquanto ele está no ar)
  ctx.fillStyle = 'rgba(12,6,3,0.32)';
  const sy = g.pulo ? p.y : p.y;
  ctx.beginPath();
  ctx.ellipse(Math.round(p.x), Math.round(sy), Math.max(3, 6 - lift * 0.4), 1.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const sq = g.squash;
  const h = img.height + (sq === -1 ? 1 : sq === 1 ? -2 : 0);
  const w = img.width + (sq === 1 ? 2 : 0);
  const x = Math.round(p.x - w / 2);
  const y = Math.round(p.y - lift - h);
  ctx.drawImage(img, x, y, w, h);
  if (realce) {
    ctx.strokeStyle = P.paper;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
  }
  if (g.ronronando) ctx.drawImage(balaoRonrona(), x + w - 3, y - 9);
}
