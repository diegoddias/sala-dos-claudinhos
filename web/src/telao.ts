// Telão do consumo na parede: só os dois limites do plano (janela de 5 h e semanal), cada um com barra
// de pixel, percentual e quando zera. Sem medida ainda: barras vazias e "SEM MEDIDA". Tela acesa: legível à noite.
// A moldura vai no fundo estático (room.ts); o conteúdo é desenhado a cada quadro, depois da luz.

import type { Box } from './room.ts';
import { nivelDe, quandoZera, type Plano } from './consumo.ts';

// Fonte 3×5 de LED, só maiúsculas, números e o pouco de pontuação que o telão usa.
const F: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111',
  '4': '101101111001001', '5': '111100111001111', '6': '111100111101111', '7': '111001010010010',
  '8': '111101111101111', '9': '111101111001111',
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', ' ': '000000000000000', '%': '101001010100101', ':': '000010000010000',
  ',': '000000000010100', '.': '000000000000010', '/': '001001010100100', '-': '000000111000000', '~': '000011110000000',
};
export const MINI_ADV = 4;
export const MINI_H = 5;

export function miniLargura(t: string): number {
  return t.length ? t.length * MINI_ADV - 1 : 0;
}

export function miniTexto(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, cor: string): void {
  ctx.fillStyle = cor;
  let cx = x;
  for (const ch of text.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')) {
    const g = F[ch] ?? F['-'];
    for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(cx + (i % 3), y + Math.floor(i / 3), 1, 1);
    cx += MINI_ADV;
  }
}

const TELA = '#0b1b1d';
const TRILHO = '#1d3533';
const APAGADO = '#5f9187';
const ACESO = '#dff8ee';
export const COR_NIVEL = { ok: '#6fd9ae', atencao: '#f2c14e', critico: '#ff5a4e' } as const;

function r(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** Moldura e tela apagada (fundo estático). */
export function drawTelaoFrame(ctx: CanvasRenderingContext2D, b: Box): void {
  r(ctx, b.x + 1, b.y + 1, b.w, b.h, 'rgba(0,0,0,0.35)');
  r(ctx, b.x, b.y, b.w, b.h, '#2a2f38');
  r(ctx, b.x, b.y, b.w, 1, '#4b5262');
  r(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, TELA);
  // suporte na parede e o ledzinho de ligado
  r(ctx, b.x + Math.floor(b.w / 2) - 3, b.y - 2, 6, 2, '#1d2129');
  r(ctx, b.x + b.w - 3, b.y + b.h - 1, 1, 1, '#6fd9ae');
}

export interface TelaoDados {
  /** null: nenhuma sessão com ponte mandou medida ainda (barras vazias e "SEM MEDIDA") */
  plano: Plano | null;
  agora: number;
}

/** 5H = janela de 5 horas; 7D = a semanal ("SEM" se confundiria com "SEM MEDIDA") */
const ROTULOS = [['5H', 'cinco'], ['7D', 'semana']] as const;

function barra(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, p: number | null): void {
  r(ctx, x, y, w, h, TRILHO);
  if (p === null) return;
  const cheio = Math.max(p > 0 ? 1 : 0, Math.min(w, Math.round((w * Math.min(100, p)) / 100)));
  r(ctx, x, y, cheio, h, COR_NIVEL[nivelDe(p)]);
}

/**
 * Conteúdo da tela (por cima da luz da noite): só os dois limites do plano, cada um com barra,
 * percentual e quando zera. Deitado (paisagem): duas linhas de barra e "ZERA hh:mm" da janela de 5 h.
 * Em pé (retrato): um bloco por janela, com a hora em que zera embaixo.
 */
export function drawTelao(ctx: CanvasRenderingContext2D, b: Box, d: TelaoDados): void {
  const x0 = b.x + 2;
  const y0 = b.y + 2;
  const w = b.w - 4;
  const h = b.h - 4;
  r(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, TELA);
  r(ctx, b.x + 1, b.y + 1, b.w - 2, 1, '#12282a'); // brilho de tela acesa
  const semMedida = miniLargura('SEM MEDIDA') <= w ? 'SEM MEDIDA' : 'S/MEDIDA';
  const pcts = ROTULOS.map(([rot, k]) => {
    const j = d.plano?.[k];
    return { rot, j, p: j ? j.percentUsed : null };
  });

  if (h >= 30) {
    let y = y0;
    for (const { rot, j, p } of pcts) {
      const ps = p === null ? '--' : `${Math.round(p)}%`;
      miniTexto(ctx, rot, x0, y, APAGADO);
      miniTexto(ctx, ps, x0 + w - miniLargura(ps), y, p === null ? APAGADO : COR_NIVEL[nivelDe(p)]);
      barra(ctx, x0, y + 6, w, 3, p);
      const z = p === null ? null : quandoZera(j!.resetsAt, d.agora, true);
      if (z && miniLargura(z) <= w) miniTexto(ctx, z, x0 + w - miniLargura(z), y + 10, APAGADO);
      y += 17;
    }
    if (!d.plano && miniLargura(semMedida) <= w) {
      // sem medida: o aviso no lugar da hora de zerar
      miniTexto(ctx, semMedida, x0, y0 + 27, ACESO);
    }
    return;
  }
  let y = y0;
  for (const { rot, p } of pcts) {
    const ps = p === null ? '--' : `${Math.round(p)}%`;
    miniTexto(ctx, rot, x0, y, APAGADO);
    const bx = x0 + 13;
    const bw = w - 13 - 13;
    barra(ctx, bx, y + 1, bw, 3, p);
    miniTexto(ctx, ps, x0 + w - miniLargura(ps), y, p === null ? APAGADO : COR_NIVEL[nivelDe(p)]);
    y += 6;
  }
  if (!d.plano) {
    if (miniLargura(semMedida) <= w) miniTexto(ctx, semMedida, x0, y, ACESO);
    return;
  }
  const j = d.plano.cinco ?? d.plano.semana;
  const z = quandoZera(j?.resetsAt, d.agora, true);
  if (z) {
    const txt = miniLargura(`ZERA ${z}`) <= w ? `ZERA ${z}` : z;
    if (miniLargura(txt) <= w) miniTexto(ctx, txt, x0, y, APAGADO);
  }
}
