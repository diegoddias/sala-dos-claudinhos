// Enfeites do Claude do dia e das comemorações: coroinha, medalhas, selinho, confete e o quadrinho de
// moldura dourada da parede. Tudo pixel, desenhado em canvas pequenos (guardados) ou direto no mundo.

import type { ConquistaId } from './dia.ts';
import { portrait } from './sprites.ts';
import { drawText, measure } from './font.ts';
import { miniLargura, miniTexto } from './telao.ts';
import { P } from './palette.ts';

type Box = { x: number; y: number; w: number; h: number };

const cache = new Map<string, HTMLCanvasElement>();

function mapa(key: string, rows: readonly string[], cores: Record<string, string>): HTMLCanvasElement {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = rows[0].length;
  c.height = rows.length;
  const ctx = c.getContext('2d')!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const cor = cores[row[x]];
      if (!cor) continue;
      ctx.fillStyle = cor;
      ctx.fillRect(x, y, 1, 1);
    }
  });
  cache.set(key, c);
  return c;
}

const OURO = '#f2c14e';
const OURO_ESCURO = '#b07d1a';

/** Coroinha 7×6 com pedrinhas. */
export function coroa(): HTMLCanvasElement {
  return mapa('coroa', ['y..y..y', 'yy.y.yy', 'yyyyyyy', 'yrybyry', 'yyyyyyy', 'ddddddd'], {
    y: OURO, r: P.red, b: '#4f8fd6', d: OURO_ESCURO,
  });
}

/** Cor do disco e desenho do miolo de cada medalha. */
export const MEDALHAS: Record<ConquistaId, { cor: string; miolo: [string, string, string] }> = {
  maratonista: { cor: P.mint, miolo: ['w..', 'ww.', 'www'] },
  cem: { cor: OURO, miolo: ['www', 'w.w', 'www'] },
  madrugador: { cor: '#ff9b3d', miolo: ['...', '.w.', 'www'] },
  coruja: { cor: '#8a6fd1', miolo: ['w.w', '...', '.w.'] },
  espionagem: { cor: P.metalDark, miolo: ['.w.', 'www', '.w.'] },
  escritor: { cor: '#4f8fd6', miolo: ['..w', '.w.', 'w..'] },
  pavio: { cor: P.red, miolo: ['.w.', '.w.', '...'] },
};

/** Medalhinha 9×10: fita em V, disco com contorno e o miolo da conquista. */
export function medalha(id: ConquistaId): HTMLCanvasElement {
  const m = MEDALHAS[id];
  const miolo = m.miolo.map((r) => r.replace(/\./g, 'd'));
  return mapa(`medalha-${id}`, [
    '.rr...uu.',
    '..rr.uu..',
    '...ruu...',
    '...kkk...',
    '..kdddk..',
    ...miolo.map((r) => `.kd${r}dk.`),
    '..kdddk..',
    '...kkk...',
  ], { r: P.red, u: '#4f8fd6', k: P.ink, d: m.cor, w: P.white });
}

/** Selinho estático (movimento reduzido): estrela para festa e conquista, nuvem cinza para erro. */
export function selo(tipo: 'festa' | 'erro'): HTMLCanvasElement {
  if (tipo === 'erro') {
    return mapa('selo-erro', ['..kkk.....', '.kgggkkk..', 'kgggggggk.', 'kgggggggk.', '.kkkkkkk..'], { k: P.ink, g: '#8c8a92' });
  }
  return mapa('selo-festa', ['....k....', '...kyk...', 'kkkkykkkk', 'kyyyyyyyk', '.kyyyyyk.', '.kyykyyk.', 'kyk...kyk', 'kk.....kk'], { k: P.ink, y: OURO });
}

/** Cores do confete. */
export const CONFETE = [OURO, P.mint, P.red, '#4f8fd6', P.cheek, P.white] as const;

/** Moldura de madeira e feltro escuro do quadro de ponto (os dois lados usam). */
export function drawMolduraQuadro(ctx: CanvasRenderingContext2D, b: Box): void {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(b.x + 2, b.y + 2, b.w, b.h);
  ctx.fillStyle = P.deskEdge;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  drawFeltro(ctx, b);
}

/** Só o feltro (o miolo do quadro, sem a moldura). */
export function drawFeltro(ctx: CanvasRenderingContext2D, b: Box): void {
  ctx.fillStyle = '#231a14';
  ctx.fillRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
}

/** Título e risco do quadro, como no ponto. */
export function drawTituloQuadro(ctx: CanvasRenderingContext2D, b: Box, titulo: string): void {
  drawText(ctx, titulo, b.x + Math.floor((b.w - measure(titulo)) / 2), b.y + 1, P.mustard);
  ctx.fillStyle = '#3a2d24';
  ctx.fillRect(b.x + 4, b.y + 11, b.w - 8, 1);
}

export interface RostoDoDia {
  nome: string;
  costume: string;
  /** "2H05", "137" */
  valor: string;
  /** "NA LIDA", "ARQUIVOS" */
  rotulo: string;
}

/** Quanto a plaquinha embaixo do quadrinho cabe, em letras miúdas. */
export const PLAQUINHA_LETRAS = 11;

/**
 * O texto da plaquinha do quadrinho do Claude do dia: só o apelido ("PINPAD"; o número fica no painel do
 * ranking); apelido comprido é cortado com ponto. Sem vencedor: "VAGA".
 */
export function textoDaPlaquinha(d: RostoDoDia | null, max = PLAQUINHA_LETRAS): string {
  if (!d) return 'VAGA';
  const nome = d.nome.trim().toUpperCase();
  return nome.length <= max ? nome : nome.slice(0, max - 1).trimEnd() + '.';
}

/** Tamanho do quadrinho (moldura dourada) e da plaquinha embaixo, para o mouse e o clique. */
export const QUADRINHO = { w: 20, h: 24 } as const;

/** Onde fica a plaquinha (centrada embaixo do quadrinho em x, y). */
export function caixaDaPlaquinha(x: number, y: number, texto: string): Box {
  const w = miniLargura(texto) + 4;
  return { x: x + Math.floor((QUADRINHO.w - w) / 2), y: y + QUADRINHO.h + 1, w, h: 7 };
}

/**
 * O quadrinho de moldura dourada da parede ("funcionário do mês"), agora o Claude do dia: o retrato do
 * vencedor com a fantasia dele, uma coroinha na moldura e a plaquinha com o apelido. Sem vencedor, o
 * claudinho de sempre e a plaquinha "VAGA".
 */
export function drawQuadrinhoDoDia(ctx: CanvasRenderingContext2D, x: number, y: number, d: RostoDoDia | null, destaque = false): void {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x + 1, y + 1, 20, 24);
  ctx.fillStyle = P.mustardDark;
  ctx.fillRect(x, y, 20, 24);
  ctx.fillStyle = P.mustard;
  ctx.fillRect(x + 1, y + 1, 18, 22);
  ctx.fillStyle = d ? '#3a5f8a' : '#2f6c70';
  ctx.fillRect(x + 2, y + 2, 16, 20);
  // retrato: da ponta do chapéu até o meio do corpo
  const img = portrait(d ? d.costume : 'nenhuma', 1, 'PARADO');
  ctx.drawImage(img, 6, d ? 4 : 12, 16, d ? 20 : 17, x + 2, d ? y + 2 : y + 4, 16, d ? 20 : 17);
  if (d) {
    const cr = coroa();
    ctx.drawImage(cr, x + Math.floor((20 - cr.width) / 2), y - 4);
  } else {
    // fitinha de mérito, como sempre
    ctx.fillStyle = P.red;
    ctx.fillRect(x + 14, y + 13, 3, 3);
    ctx.fillRect(x + 15, y + 16, 1, 2);
    ctx.fillStyle = P.mustard;
    ctx.fillRect(x + 15, y + 14, 1, 1);
  }
  // plaquinha de latão com o apelido
  const t = textoDaPlaquinha(d);
  const p = caixaDaPlaquinha(x, y, t);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(p.x + 1, p.y + 1, p.w, p.h);
  ctx.fillStyle = OURO_ESCURO;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.fillStyle = d ? OURO : '#c9b98a';
  ctx.fillRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
  miniTexto(ctx, t, p.x + 2, p.y + 1, P.ink);
  if (destaque) {
    ctx.strokeStyle = P.paper;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1.5, y - 1.5, 23, p.y + p.h - y + 3);
  }
}
