// A plantinha da sala cresce com os commits do dia (git commit e git push que deram certo, somados de todas
// as conversas da sala; /api/dia) em 4 estágios, e murcha um pouco se ninguém trabalhou nas últimas 2 h
// durante o dia. Virou o dia, volta ao broto. Regras puras (testadas em test/brincadeiras.test.ts) e o desenho.

import { P } from './palette.ts';
import { retangulo } from './pixel.ts';

export type Estagio = 0 | 1 | 2 | 3;
export const NOMES_DOS_ESTAGIOS = ['broto', 'muda', 'planta', 'florida'] as const;
/** A partir de quantos commits do dia a planta passa para o estágio 1, 2 e 3. */
export const COMMITS_POR_ESTAGIO: readonly number[] = [1, 3, 6];
/** Sem ninguém trabalhando há isto, de dia, a planta murcha. */
export const MURCHA_MS = 2 * 3600_000;
/** "De dia" para a planta: das 8h às 20h. */
export const DIA_COMECA = 8;
export const DIA_ACABA = 20;

export function estagioDaPlanta(commits: number): Estagio {
  let e = 0;
  for (const lim of COMMITS_POR_ESTAGIO) if (commits >= lim) e++;
  return e as Estagio;
}

/** Os commits de hoje somados (números de outro dia valem zero: virou o dia, broto de novo). */
export function commitsDeHoje(resp: { dia: string; sessoes: Array<{ commits?: number }> } | null, hoje: string): number {
  if (!resp || resp.dia !== hoje) return 0;
  return resp.sessoes.reduce((s, x) => s + (x.commits ?? 0), 0);
}

/** O último trabalho de hoje (ms), de /api/dia; 0 se não houve. */
export function ultimoTrabalho(resp: { dia: string; sessoes: Array<{ ultimoEm?: number }> } | null, hoje: string): number {
  if (!resp || resp.dia !== hoje) return 0;
  return resp.sessoes.reduce((m, x) => Math.max(m, x.ultimoEm ?? 0), 0);
}

/**
 * Murcha: é de dia (8h às 20h), ninguém está trabalhando agora e o último trabalho foi há mais de 2 h (ou não
 * houve trabalho hoje e já passou das 10h, 2 h depois de o dia da planta começar).
 */
export function murcha(hora: number, agora: number, ultimo: number, alguemTrabalhando: boolean): boolean {
  if (alguemTrabalhando || hora < DIA_COMECA || hora >= DIA_ACABA) return false;
  if (!ultimo) return hora >= DIA_COMECA + 2;
  return agora - ultimo > MURCHA_MS;
}

type Folha = [number, number, number, number, 0 | 1 | 2];

/** As folhas de cada estágio (x, y relativos ao canto do vaso grande, largura, altura, tom). */
const FOLHAS: Record<Estagio, Folha[]> = {
  0: [[8, 11, 1, 4, 0], [6, 11, 2, 2, 1], [9, 10, 2, 2, 2]],
  1: [[8, 6, 2, 9, 0], [4, 9, 4, 2, 1], [10, 8, 4, 2, 1], [5, 5, 3, 2, 2], [10, 4, 3, 2, 2]],
  2: [[6, 2, 3, 13, 0], [2, 6, 5, 3, 1], [10, 4, 6, 3, 1], [0, 10, 6, 3, 2], [11, 9, 7, 3, 2], [4, 0, 3, 5, 1], [9, -1, 3, 6, 2], [7, 12, 4, 4, 1]],
  3: [[6, 0, 3, 15, 0], [2, 5, 5, 3, 1], [10, 3, 6, 3, 1], [0, 9, 6, 3, 2], [11, 8, 7, 3, 2], [4, -2, 3, 6, 1], [9, -3, 3, 7, 2], [7, 12, 4, 4, 1], [1, 2, 3, 3, 1], [14, 1, 3, 3, 2]],
};
const FLORES: Array<[number, number, string]> = [[4, -4, '#f78fb3'], [10, -5, P.mustard], [1, 0, '#f78fb3'], [15, -1, P.paper], [12, 2, '#f78fb3']];

/** A planta grande no vaso (x, y como o vaso de sempre, 18×28) no estágio e, se for o caso, murcha. */
export function desenharPlanta(ctx: CanvasRenderingContext2D, x: number, y: number, estagio: Estagio, murchou: boolean): void {
  retangulo(ctx, x + 3, y + 26, 13, 2, 'rgba(0,0,0,0.3)');
  retangulo(ctx, x + 3, y + 16, 12, 10, P.pot);
  retangulo(ctx, x + 2, y + 15, 14, 3, P.potDark);
  retangulo(ctx, x + 12, y + 18, 2, 7, P.potDark);
  // terra
  retangulo(ctx, x + 4, y + 15, 10, 1, '#4a3220');
  const tons = murchou ? ['#5e6b2e', '#8a8a3c', '#a99a4c'] : [P.leafDark, P.leaf, P.leafHi];
  const cai = murchou ? 2 : 0;
  for (const [lx, ly, w, h, tom] of FOLHAS[estagio]) {
    // murcha: as folhas de fora caem um pouco para os lados e para baixo (o caule continua no lugar)
    const lado = tom === 0 ? 0 : lx < 7 ? -1 : 1;
    const dy = tom === 0 ? 0 : Math.min(cai, Math.max(0, 15 - (ly + h)));
    retangulo(ctx, x + lx + (murchou ? lado : 0), y + ly + dy, w, h, tons[tom]);
  }
  if (estagio === 3 && !murchou) for (const [fx, fy, cor] of FLORES) {
    retangulo(ctx, x + fx, y + fy, 2, 2, cor);
    retangulo(ctx, x + fx, y + fy, 1, 1, P.white);
  }
  if (murchou) retangulo(ctx, x + 13, y + 14, 2, 1, '#8a7a3c'); // uma folha seca caída no vaso
}
