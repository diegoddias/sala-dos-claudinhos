// Guardar a bolinha de papel: cesta (soltar a bolinha em cima da lixeira), o voo em arco até a lixeira, a
// escolha de quem guarda, o cansaço de quem chuta e a máquina do "guardar" (ir até a bolinha, pegar, levar
// e soltar na lixeira). Tudo puro (testado em test/cesta.test.ts); brincadeiras.ts liga ao mundo.

import type { Layout, Pt } from './room.ts';
import { lixeiraDe } from './bola.ts';

// ---------------------------------------------------------------------------
// Cesta

/** Folga do hit-test da cesta em volta da lixeira (px do mundo): não precisa mirar no pixel. */
export const FOLGA_CESTA = 8;

/** O ponteiro (px do mundo) soltou a bolinha em cima da lixeira (com folga)? */
export function naCesta(l: Layout, x: number, y: number, folga = FOLGA_CESTA): boolean {
  const c = lixeiraDe(l);
  return x >= c.x - folga && x <= c.x + c.w + folga && y >= c.y - folga - 4 && y <= c.y + c.h + folga;
}

// ---------------------------------------------------------------------------
// Voo até a lixeira

export interface Ponto3 {
  x: number;
  y: number;
  z: number;
}

export interface Voo {
  de: Ponto3;
  /** chão debaixo da boca da lixeira e a altura da boca */
  para: Ponto3;
  pico: number;
  dur: number;
  t: number;
  /** o texto que sobe quando entra ("+1", "CESTA!") */
  texto: string;
}

/** Depois do arco, a bolinha afunda na lixeira por este tempo. */
export const ENTRAR_S = 0.22;

/** O alvo do voo: o chão rente à lixeira, com a altura que põe a bolinha na boca dela. */
export function alvoNaLixeira(l: Layout): Ponto3 {
  const c = lixeiraDe(l);
  const y = l.wallH + 3;
  // a bolinha (5 px) é desenhada em y - z - 5: o topo dela fica 4 px acima da boca
  return { x: c.boca.x, y, z: y - c.y - 1 };
}

export function novoVoo(de: Ponto3, para: Ponto3, texto: string): Voo {
  const d = Math.hypot(para.x - de.x, para.y - de.y);
  return { de: { ...de }, para, pico: 14 + Math.min(40, d * 0.22), dur: 0.4 + Math.min(0.5, d / 400), t: 0, texto };
}

/** Onde a bolinha está no voo (`t` em segundos); depois do arco, afunda na boca. */
export function pontoDoVoo(v: Voo, t: number): Ponto3 & { entrando: boolean } {
  if (t >= v.dur) {
    const k = Math.min(1, (t - v.dur) / ENTRAR_S);
    return { x: v.para.x, y: v.para.y, z: v.para.z - 6 * k, entrando: true };
  }
  const k = Math.max(0, t / v.dur);
  return {
    x: v.de.x + (v.para.x - v.de.x) * k,
    y: v.de.y + (v.para.y - v.de.y) * k,
    z: v.de.z + (v.para.z - v.de.z) * k + v.pico * 4 * k * (1 - k),
    entrando: false,
  };
}

export function vooAcabou(v: Voo): boolean {
  return v.t >= v.dur + ENTRAR_S;
}

// ---------------------------------------------------------------------------
// Quem guarda

export interface Candidato {
  id: string;
  x: number;
  y: number;
  /** de folga, solto e à toa (dá para mandar) */
  livre: boolean;
}

/** O claudinho de folga mais perto da bolinha, ou null se ninguém está de folga. O gato nunca guarda. */
export function escolherGuardador(cs: ReadonlyArray<Candidato>, bola: Pt): string | null {
  let melhor: Candidato | null = null;
  let dm = Infinity;
  for (const c of cs) {
    if (!c.livre) continue;
    const d = Math.hypot(c.x - bola.x, c.y - bola.y);
    if (d < dm) {
      dm = d;
      melhor = c;
    }
  }
  return melhor?.id ?? null;
}

// ---------------------------------------------------------------------------
// Cansaço de quem chuta

/** Chutes seguidos de um mesmo jogador até ele perder o interesse. */
export const CHUTES_SEGUIDOS = 3;
/** Chutes na rodada (todos juntos) até um claudinho de folga guardar a bolinha. */
export const CHUTES_DA_RODADA = 6;
/** Quanto tempo quem cansou fica sem querer chutar. */
export const CANSADO_S = 30;

export class Cansaco {
  /** chutes na rodada (desde que a bolinha saiu da lixeira) */
  total = 0;
  private seguidos = new Map<string, number>();
  private ate = new Map<string, number>();

  /**
   * Alguém chutou no instante `t` (s). `cansou`: esse jogador acabou de perder o interesse; `guardar`: a
   * rodada passou da conta e é hora de guardar a bolinha (só uma vez por rodada).
   */
  chutou(quem: string, t: number): { cansou: boolean; guardar: boolean } {
    this.total++;
    const n = (this.seguidos.get(quem) ?? 0) + 1;
    let cansou = false;
    if (n >= CHUTES_SEGUIDOS) {
      this.ate.set(quem, t + CANSADO_S);
      this.seguidos.set(quem, 0);
      cansou = true;
    } else this.seguidos.set(quem, n);
    return { cansou, guardar: this.total === CHUTES_DA_RODADA };
  }

  cansado(quem: string, t: number): boolean {
    return t < (this.ate.get(quem) ?? -Infinity);
  }

  /** A rodada passou da conta: ninguém mais corre atrás (até a bolinha sair de novo). */
  get encerrada(): boolean {
    return this.total >= CHUTES_DA_RODADA;
  }

  /** Bolinha nova: rodada nova (o cansaço de cada um continua valendo). */
  novaRodada(): void {
    this.total = 0;
    this.seguidos.clear();
  }
}

// ---------------------------------------------------------------------------
// O "guardar": ir até a bolinha, pegar, levar até a lixeira e soltar lá dentro

export type FaseGuarda = 'indo' | 'levando';

export interface Guarda {
  quem: string;
  fase: FaseGuarda;
  /** segundos na fase */
  t: number;
}

/** Perto assim da bolinha (px, com o y pesando mais), pega. */
export const PEGA_DIST = 8;
/** Perto assim da lixeira, solta lá dentro. */
export const SOLTA_DIST = 18;
/** Demorou mais que isto numa fase (ficou preso, foi chamado para outra coisa): desiste. */
export const GUARDA_MAX_S = 20;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, (a.y - b.y) * 1.4);

export function novaGuarda(quem: string): Guarda {
  return { quem, fase: 'indo', t: 0 };
}

/**
 * Um passo da guarda. `quem`: onde está quem guarda (null se sumiu ou foi chamado para outra coisa);
 * `bola`: o chão debaixo da bolinha; `lixeira`: o ponto do chão em frente à lixeira.
 * Devolve 'segue', 'pegou' (passou a levar), 'soltou' (chegou: a bolinha vai para dentro) ou 'desistiu'.
 */
export function passoDaGuarda(g: Guarda, dt: number, quem: Pt | null, bola: Pt, lixeira: Pt): 'segue' | 'pegou' | 'soltou' | 'desistiu' {
  if (!quem) return 'desistiu';
  g.t += dt;
  if (g.fase === 'indo') {
    if (dist(quem, bola) < PEGA_DIST) {
      g.fase = 'levando';
      g.t = 0;
      return 'pegou';
    }
  } else if (dist(quem, lixeira) < SOLTA_DIST) return 'soltou';
  return g.t > GUARDA_MAX_S ? 'desistiu' : 'segue';
}

/** O ponto do chão em frente à lixeira, onde quem guarda para para soltar a bolinha. */
export function frenteDaLixeira(l: Layout): Pt {
  const c = lixeiraDe(l);
  return { x: c.boca.x, y: l.wallH + 12 };
}
