// Cenas raras com o gato e o "juntar a folha" que o gato derrubou. Tudo puro (testado em test/cenas.test.ts):
// o sorteio das cenas (aleatório injetável, intervalo mínimo entre uma e outra), a escolha de quem faz cada
// tarefa e as máquinas de estado. brincadeiras.ts liga ao mundo (gato, claudinhos, mini agentes).
//
// - Carinho no gato: um claudinho de folga perto do gato vai até ele e faz carinho (corações, ronrono, os
//   dois com cara feliz).
// - Agente secreto incomodando: um mini agente rodeia e cutuca o gato; o gato arrepia, dá uma patada e foge;
//   o agente leva susto. Só quando há mini agente na sala.
// - Juntar a folha: a folha que o gato derrubou fica no chão um tempinho; depois o claudinho de folga mais
//   perto anda até ela, se abaixa, pega e leva de volta para a mesa de onde caiu.

import type { Pt } from './room.ts';
import { escolherGuardador, type Candidato } from './cesta.ts';

// ---------------------------------------------------------------------------
// Frequências (fáceis de ajustar)

/** Carinho no gato: em média uma vez a cada isto (s), por sala. */
export const CARINHO_MEDIA_S = 10 * 60;
/** Agente secreto incomodando o gato: em média uma vez a cada isto (s), só com mini agente na sala. */
export const AGENTE_MEDIA_S = 15 * 60;
/** Nunca duas cenas mais perto que isto (s), contado do fim da anterior. */
export const CENA_MIN_S = 4 * 60;
/** De quanto em quanto tempo (s) o sorteio é feito. */
export const CENA_CHECA_S = 5;
/** Só faz carinho quem está perto do gato (px do mundo). */
export const RAIO_CARINHO = 160;

/** Chance de uma cena com média `media` (s) acontecer num sorteio a cada `passo` (s): processo de Poisson. */
export function chanceNoPasso(media: number, passo = CENA_CHECA_S): number {
  return media > 0 ? 1 - Math.exp(-passo / media) : 0;
}

export type TipoCena = 'carinho' | 'agente';

/**
 * Sorteio de uma cena no instante `t` (s). `ultimaFim`: quando acabou a última (respeita o intervalo
 * mínimo). `possiveis`: o que dá para fazer agora (alguém de folga perto do gato; mini agente na sala).
 */
export function sortearCena(
  t: number, ultimaFim: number, possiveis: { carinho: boolean; agente: boolean }, rand: () => number, passo = CENA_CHECA_S,
): TipoCena | null {
  if (t - ultimaFim < CENA_MIN_S) return null;
  if (possiveis.agente && rand() < chanceNoPasso(AGENTE_MEDIA_S, passo)) return 'agente';
  if (possiveis.carinho && rand() < chanceNoPasso(CARINHO_MEDIA_S, passo)) return 'carinho';
  return null;
}

// ---------------------------------------------------------------------------
// Quem faz

/** O mais perto de `alvo` entre os livres que não estão ocupados com outra tarefa (um claudinho por tarefa). */
export function escolherQuem(cs: ReadonlyArray<Candidato>, alvo: Pt, ocupados: ReadonlySet<string>, raio = Infinity): string | null {
  return escolherGuardador(
    cs.map((c) => ({ ...c, livre: c.livre && !ocupados.has(c.id) && Math.hypot(c.x - alvo.x, c.y - alvo.y) <= raio })),
    alvo,
  );
}

// ---------------------------------------------------------------------------
// A cena

/** Carinho: quanto dura (s). */
export const CARINHO_S = 4;
/** Agente: rodeando e cutucando (s) até o gato perder a paciência. */
export const CUTUCA_S = 3;
/** Agente: a patada, o susto e a fuga (s). */
export const PATADA_S = 1.4;
/** Indo até o gato há mais que isto: desiste. */
export const CENA_INDO_MAX_S = 15;
/** Perto assim do gato, começa (px, y pesando mais). */
export const PERTO_DO_GATO = 14;

export type FaseCena = 'indo' | 'agindo' | 'patada';

export interface Cena {
  tipo: TipoCena;
  /** id do claudinho (carinho) ou chave do mini agente (agente) */
  quem: string;
  fase: FaseCena;
  t: number;
}

export function novaCena(tipo: TipoCena, quem: string): Cena {
  return { tipo, quem, fase: 'indo', t: 0 };
}

export const pertoDoGato = (a: Pt, gato: Pt) => Math.hypot(a.x - gato.x, (a.y - gato.y) * 1.4) < PERTO_DO_GATO;

/**
 * Um passo da cena. `ok`: quem faz e o gato continuam disponíveis; `perto`: quem faz chegou no gato.
 * Devolve 'chegou' (começa o carinho / a cutucada), 'patada' (o gato perdeu a paciência), 'acabou' ou 'desistiu'.
 */
export function passoDaCena(c: Cena, dt: number, ok: boolean, perto: boolean): 'segue' | 'chegou' | 'patada' | 'acabou' | 'desistiu' {
  if (!ok) return 'desistiu';
  c.t += dt;
  if (c.fase === 'indo') {
    if (perto) {
      c.fase = 'agindo';
      c.t = 0;
      return 'chegou';
    }
    return c.t > CENA_INDO_MAX_S ? 'desistiu' : 'segue';
  }
  if (c.fase === 'agindo') {
    if (c.tipo === 'carinho') return c.t >= CARINHO_S ? 'acabou' : 'segue';
    if (c.t >= CUTUCA_S) {
      c.fase = 'patada';
      c.t = 0;
      return 'patada';
    }
    return 'segue';
  }
  return c.t >= PATADA_S ? 'acabou' : 'segue';
}

/** Rodeando o gato: o ponto do agente na volta (meia elipse, como a roda em volta do chefe). */
export function pontoRodeando(gato: Pt, t: number): Pt {
  const a = t * 2.4;
  return { x: gato.x + Math.cos(a) * 11, y: gato.y + 2 + Math.sin(a) * 5 };
}

// ---------------------------------------------------------------------------
// Juntar a folha derrubada

/** A folha fica no chão entre isto e JUNTAR_ATE_S (s) antes de alguém juntar. */
export const JUNTAR_DE_S = 20;
export const JUNTAR_ATE_S = 60;
/** Ninguém de folga: tenta de novo a cada isto (s). */
export const JUNTAR_DE_NOVO_S = 3;
/** Abaixado pegando a folha (s). */
export const ABAIXAR_S = 0.7;
/** Preso numa fase mais que isto: desiste (a folha fica onde está e espera de novo). */
export const JUNTAR_MAX_S = 25;
const PEGA = 8;
const ENTREGA = 12;

/** Quanto tempo esta folha espera no chão antes de alguém juntar. */
export function esperaDaFolha(rand: () => number): number {
  return JUNTAR_DE_S + rand() * (JUNTAR_ATE_S - JUNTAR_DE_S);
}

export type FaseJuntar = 'indo' | 'abaixando' | 'levando';

export interface Juntar {
  quem: string;
  fase: FaseJuntar;
  t: number;
}

export function novoJuntar(quem: string): Juntar {
  return { quem, fase: 'indo', t: 0 };
}

const perto = (a: Pt, b: Pt, d: number) => Math.hypot(a.x - b.x, (a.y - b.y) * 1.4) < d;

/**
 * Um passo do juntar. `quem`: onde está quem junta (null se sumiu ou foi trabalhar); `folha`: onde está a
 * folha no chão; `mesa`: o ponto do chão em frente à mesa de onde ela caiu.
 * Devolve 'abaixou' (chegou na folha), 'pegou' (levantou com ela), 'entregou' (pôs na mesa) ou 'desistiu'.
 */
export function passoDoJuntar(j: Juntar, dt: number, quem: Pt | null, folha: Pt, mesa: Pt): 'segue' | 'abaixou' | 'pegou' | 'entregou' | 'desistiu' {
  if (!quem) return 'desistiu';
  j.t += dt;
  if (j.fase === 'indo' && perto(quem, folha, PEGA)) {
    j.fase = 'abaixando';
    j.t = 0;
    return 'abaixou';
  }
  if (j.fase === 'abaixando') {
    if (j.t < ABAIXAR_S) return 'segue';
    j.fase = 'levando';
    j.t = 0;
    return 'pegou';
  }
  if (j.fase === 'levando' && perto(quem, mesa, ENTREGA)) return 'entregou';
  return j.t > JUNTAR_MAX_S ? 'desistiu' : 'segue';
}
