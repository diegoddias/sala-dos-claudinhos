// Onde cada plaquinha de nome vai na tela, sem uma cobrir a outra.
// Quem tem prioridade maior escolhe primeiro; quem não acha lugar fica escondido (aparece ao passar o mouse).

import { fit, LINE_H } from './font.ts';

export interface LabelReq {
  id: string;
  /** centro horizontal desejado */
  x: number;
  /** topo desejado */
  y: number;
  w: number;
  h: number;
  /** maior primeiro: selecionado > mouse em cima > dúvida > trabalhando > folga */
  priority: number;
  /** sempre aparece, mesmo cobrindo outra (selecionado, mouse em cima) */
  force?: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function overlaps(a: Rect, b: Rect, pad = 0): boolean {
  return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
}

/**
 * Tenta a posição desejada e depois desloca meia ou uma altura para baixo/para cima e um pouco para os lados.
 * Retorna o retângulo de cada plaquinha, ou null quando ela fica escondida.
 * `blocked` são áreas que nenhuma plaquinha deve cobrir (ex.: a barra de controles).
 */
export function placeLabels(reqs: LabelReq[], bounds: { w: number; h: number }, blocked: Rect[] = [], gap = 2): Map<string, Rect | null> {
  const out = new Map<string, Rect | null>();
  const placed: Rect[] = [...blocked];
  const order = [...reqs].sort((a, b) => b.priority - a.priority || a.y - b.y || a.x - b.x);
  for (const r of order) {
    const step = r.h + gap;
    const tries: Array<[number, number]> = [
      [0, 0], [0, step], [0, -step], [-r.w * 0.35, 0], [r.w * 0.35, 0],
      [-r.w * 0.35, step], [r.w * 0.35, step], [0, 2 * step], [0, -2 * step],
    ];
    let chosen: Rect | null = null;
    const base = clamp({ x: Math.round(r.x - r.w / 2), y: Math.round(r.y), w: r.w, h: r.h }, bounds);
    for (const [dx, dy] of tries) {
      const rect = clamp({ ...base, x: Math.round(base.x + dx), y: Math.round(base.y + dy) }, bounds);
      if (!placed.some((p) => overlaps(rect, p, gap - 1))) {
        chosen = rect;
        break;
      }
    }
    if (!chosen && r.force) chosen = clamp({ x: Math.round(r.x - r.w / 2), y: Math.round(r.y), w: r.w, h: r.h }, bounds);
    if (chosen) placed.push(chosen);
    out.set(r.id, chosen);
  }
  return out;
}

function clamp(r: Rect, b: { w: number; h: number }): Rect {
  return {
    ...r,
    x: Math.max(2, Math.min(b.w - r.w - 2, r.x)),
    y: Math.max(2, Math.min(b.h - r.h - 2, r.y)),
  };
}

// ---------------------------------------------------------------------------
// Tamanho e texto da plaquinha

/** Caracteres da plaquinha normal; ao passar o mouse (ou com o crachá aberto) vai até FULL_CHARS. */
export const SHORT_CHARS = 14;
export const FULL_CHARS = 40;
/** Em pontos da fonte: faixa do estado, folga antes do texto e depois dele. */
export const CHIP_STRIPE = 1;
export const CHIP_PAD_LEFT = 3;
export const CHIP_PAD_RIGHT = 2;
/** Altura da linha da fonte (2 acima para acentos + 7 + 2 abaixo para cedilha), sem folga extra. */
export const CHIP_LINES = LINE_H;

/**
 * O que a plaquinha diz. Normal: o nome da lista da ponte, senão o apelido dos ajustes, senão o título,
 * cortado em SHORT_CHARS. Com o mouse em cima ou o crachá aberto: o apelido ou o título inteiro.
 */
export function chipText(s: { title: string; ponteNome?: string; apelido?: string }, full: boolean): string {
  const apelido = s.apelido?.trim();
  if (full) return fit(apelido || s.title, FULL_CHARS);
  return fit(s.ponteNome?.trim() || apelido || s.title, SHORT_CHARS);
}

/** Pixels de tela por ponto da fonte: nunca menos de 2 px CSS (legível em 1280×720), crescendo devagar com a escala. */
export function chipScale(scale: number, dpr: number): number {
  return Math.max(Math.round(2 * dpr), Math.floor(scale / 3));
}

/** Largura e altura da plaquinha, em pixels de tela, para um texto de `textUnits` pontos. */
export function chipSize(textUnits: number, L: number, extraPx = 0): { w: number; h: number } {
  return { w: (textUnits + CHIP_PAD_LEFT + CHIP_PAD_RIGHT) * L + extraPx, h: CHIP_LINES * L };
}
