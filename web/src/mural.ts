// Mural de recados: o quadro de cortiça da parede com os bilhetes pregados (papeizinhos coloridos com um
// alfinete). Aqui ficam o lugar do quadro, o desenho, qual bilhete está debaixo do mouse e a montagem do
// "entregar para", que usa o mesmo envio do crachá (api.enviarResposta, rota /api/ponte/enviar).

import type { SessionInfo } from '../../shared/types.ts';
import type { Box, Layout } from './room.ts';
import { propBoxes } from './room.ts';
import { retangulo } from './pixel.ts';
import { P } from './palette.ts';

export const MAX_BILHETE = 280;

export interface EntregaSala {
  sessionId: string;
  nome: string;
  replyId: string;
  em: number;
}

export interface BilheteSala {
  id: string;
  texto: string;
  cor: number;
  criadoEm: number;
  entregue?: EntregaSala;
}

/** Cores dos papeizinhos (o índice vem do servidor). */
export const CORES_DOS_BILHETES = ['#fff59a', '#ffc2d6', '#bfe8ff', '#c8f2c2', '#ffd59e'] as const;
export const NOMES_DAS_CORES = ['amarelo', 'rosa', 'azul', 'verde', 'laranja'] as const;

export const MURAL_W = 34;
export const MURAL_H = 24;

export interface LugarDoMural extends Box {
  /** sem espaço na parede: os bilhetes vão no quadro branco */
  noQuadroBranco: boolean;
  /** sem vão nem quadro branco: um quadrinho de cortiça pendurado na porta */
  naPorta?: true;
}

const cobre = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Onde fica o mural: o primeiro vão da parede (acima do lambri) que cabe o quadro de cortiça sem encostar em
 * nada; sem vão, os bilhetes vão no quadro branco; sem quadro branco, num quadrinho de cortiça pendurado na
 * porta (a porta existe em toda sala).
 */
export function lugarDoMural(l: Layout): LugarDoMural | null {
  const parede = propBoxes(l).filter((b) => b.y < l.wallH - 13);
  const folga = 3;
  const baixo = l.wallH - 14 - MURAL_H;
  for (let y = 10; y <= baixo; y += 2) {
    for (let x = 6; x + MURAL_W <= l.W - 6; x += 2) {
      const caixa = { x: x - folga, y: y - folga, w: MURAL_W + 2 * folga, h: MURAL_H + 2 * folga };
      if (parede.every((b) => !cobre(caixa, b))) return { x, y, w: MURAL_W, h: MURAL_H, noQuadroBranco: false };
    }
  }
  if (l.board) return { x: l.board.x + 2, y: l.board.y + 2, w: 42, h: 25, noQuadroBranco: true };
  return { x: Math.round(l.door.x - 10), y: l.wallH - 40, w: 20, h: 17, noQuadroBranco: false, naPorta: true };
}

/** Onde cada bilhete aparece no mural (os mais novos por cima; além do que cabe, os mais velhos se escondem). */
export function posicoesDosBilhetes(m: Box, n: number): Box[] {
  const bw = 7;
  const bh = 6;
  const cols = Math.max(1, Math.floor((m.w - 3) / (bw + 1)));
  const rows = Math.max(1, Math.floor((m.h - 3) / (bh + 1)));
  const cabe = cols * rows;
  const out: Box[] = [];
  for (let i = 0; i < n; i++) {
    // passou do que cabe: os mais velhos somem por baixo dos novos (mesma casa, 1 px de lado)
    const k = i < n - cabe ? -1 : i - Math.max(0, n - cabe);
    if (k < 0) {
      out.push({ x: -999, y: -999, w: 0, h: 0 });
      continue;
    }
    const c = k % cols;
    const r = Math.floor(k / cols);
    const torto = (k * 7) % 3 - 1;
    out.push({ x: m.x + 2 + c * (bw + 1), y: m.y + 2 + r * (bh + 1) + (torto > 0 ? 1 : 0), w: bw, h: bh });
  }
  return out;
}

/** O bilhete debaixo do ponto (px do mundo), o mais novo primeiro. */
export function bilheteEm(m: Box, bilhetes: readonly BilheteSala[], x: number, y: number): BilheteSala | null {
  const pos = posicoesDosBilhetes(m, bilhetes.length);
  for (let i = bilhetes.length - 1; i >= 0; i--) {
    const p = pos[i];
    if (x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h) return bilhetes[i];
  }
  return null;
}

export function noMural(m: Box, x: number, y: number): boolean {
  return x >= m.x - 1 && x <= m.x + m.w + 1 && y >= m.y - 1 && y <= m.y + m.h + 1;
}

/** Desenha o quadro de cortiça (ou nada, no quadro branco) e os bilhetes. */
export function desenharMural(ctx: CanvasRenderingContext2D, m: LugarDoMural, bilhetes: readonly BilheteSala[], realce: string | null, todo = false): void {
  if (!m.noQuadroBranco) {
    retangulo(ctx, m.x + 1, m.y + 1, m.w, m.h, 'rgba(0,0,0,0.3)');
    retangulo(ctx, m.x, m.y, m.w, m.h, P.deskEdge);
    retangulo(ctx, m.x + 1, m.y + 1, m.w - 2, m.h - 2, '#b8885a');
    // pintinhas da cortiça
    for (let i = 0; i < 18; i++) {
      const px = m.x + 2 + ((i * 11) % (m.w - 4));
      const py = m.y + 2 + ((i * 7) % (m.h - 4));
      retangulo(ctx, px, py, 1, 1, i % 2 ? '#9c6f45' : '#c99a6a');
    }
  }
  const pos = posicoesDosBilhetes(m, bilhetes.length);
  bilhetes.forEach((b, i) => {
    const p = pos[i];
    if (p.w <= 0) return;
    retangulo(ctx, p.x + 1, p.y + 1, p.w, p.h, 'rgba(0,0,0,0.25)');
    retangulo(ctx, p.x, p.y, p.w, p.h, CORES_DOS_BILHETES[b.cor] ?? CORES_DOS_BILHETES[0]);
    // linhas de texto
    retangulo(ctx, p.x + 1, p.y + 2, p.w - 2, 1, 'rgba(29,21,33,0.35)');
    retangulo(ctx, p.x + 1, p.y + 4, p.w - 3, 1, 'rgba(29,21,33,0.35)');
    // alfinete
    retangulo(ctx, p.x + 3, p.y, 1, 1, b.entregue ? P.mintDark : P.red);
    // entregue: um carimbo verde no canto
    if (b.entregue) retangulo(ctx, p.x + p.w - 2, p.y + p.h - 2, 2, 2, P.mintDark);
    if (realce === b.id) {
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x - 0.5, p.y - 0.5, p.w + 1, p.h + 1);
    }
  });
  if (todo) {
    ctx.strokeStyle = P.paper;
    ctx.lineWidth = 1;
    ctx.strokeRect(m.x - 1.5, m.y - 1.5, m.w + 3, m.h + 3);
  }
}

// ---------------------------------------------------------------------------
// Entregar para um claudinho

export type EnvioDoBilhete = { ok: true; sessionId: string; texto: string } | { ok: false; erro: string };

/**
 * Monta o envio de um bilhete para uma conversa, com as regras do crachá: só uma conversa que está na sala
 * (lista da ponte) e ainda não entregue. O texto vai como está (já validado ao pregar). Quem envia é
 * api.enviarResposta: a mesma rota e as mesmas checagens do servidor.
 */
export function envioDoBilhete(b: BilheteSala | undefined, sessionId: string, naSala: readonly Pick<SessionInfo, 'id'>[]): EnvioDoBilhete {
  if (!b) return { ok: false, erro: 'bilhete não encontrado' };
  if (b.entregue) return { ok: false, erro: `já foi entregue para ${b.entregue.nome}` };
  if (!naSala.some((s) => s.id === sessionId)) return { ok: false, erro: 'essa conversa não está na sala' };
  if (!b.texto.trim() || b.texto.length > MAX_BILHETE) return { ok: false, erro: 'bilhete fora do tamanho' };
  return { ok: true, sessionId, texto: b.texto };
}

/** O texto do mouse em cima de um bilhete. */
export function dicaDoBilhete(b: BilheteSala): string {
  return b.entregue ? `${b.texto}\n— entregue para ${b.entregue.nome}` : b.texto;
}
