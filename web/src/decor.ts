// Móveis extras da sala em retrato: mesinha de centro, poltrona, impressora, planta pequena e tapetinho.
// Cada função desenha a partir do canto de cima à esquerda; os tamanhos estão em DECOR_SIZE.

import { P } from './palette.ts';

/** Largura e altura (px do mundo) do que cada peça ocupa no chão, sombra incluída. */
export const DECOR_SIZE = {
  mesinha: { w: 30, h: 13 },
  poltrona: { w: 22, h: 24 },
  impressora: { w: 20, h: 24 },
  plantinha: { w: 12, h: 18 },
} as const;

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** Mesinha de centro com duas canecas e uma revista. */
export function drawCoffeeTable(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 1, y + 10, 29, 3, 'rgba(0,0,0,0.3)');
  rect(ctx, x, y + 2, 30, 3, P.deskTopHi);
  rect(ctx, x, y + 5, 30, 4, P.deskFront);
  rect(ctx, x, y + 9, 30, 1, P.deskEdge);
  rect(ctx, x + 2, y + 10, 2, 2, P.deskLeg);
  rect(ctx, x + 26, y + 10, 2, 2, P.deskLeg);
  rect(ctx, x + 5, y, 3, 3, P.white);
  rect(ctx, x + 5, y, 3, 1, '#6b3f22');
  rect(ctx, x + 21, y, 3, 3, P.red);
  rect(ctx, x + 12, y + 2, 7, 2, P.navy);
  rect(ctx, x + 13, y + 2, 5, 1, P.mustard);
}

/** Poltrona virada para a direita (para a mesinha). */
export function drawArmchair(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 1, y + 21, 21, 3, 'rgba(0,0,0,0.3)');
  rect(ctx, x, y, 8, 21, P.sofaDark); // encosto
  rect(ctx, x + 1, y + 1, 6, 19, P.sofa);
  rect(ctx, x + 2, y + 2, 2, 16, P.sofaHi);
  rect(ctx, x + 6, y + 10, 15, 9, P.sofaDark); // assento
  rect(ctx, x + 7, y + 10, 13, 5, P.sofa);
  rect(ctx, x + 6, y + 6, 15, 4, P.sofaDark); // braço de trás
  rect(ctx, x + 7, y + 7, 13, 2, P.sofaHi);
  rect(ctx, x + 2, y + 20, 2, 2, P.deskLeg);
  rect(ctx, x + 18, y + 19, 2, 2, P.deskLeg);
}

/** Impressora num gabinete baixo, com uma folha saindo. */
export function drawPrinter(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 1, y + 21, 19, 3, 'rgba(0,0,0,0.3)');
  rect(ctx, x, y + 10, 20, 11, P.deskFront); // gabinete
  rect(ctx, x, y + 10, 20, 1, P.deskEdge);
  rect(ctx, x + 9, y + 12, 1, 8, P.deskEdge);
  rect(ctx, x + 3, y + 15, 3, 1, P.metal);
  rect(ctx, x + 13, y + 15, 3, 1, P.metal);
  rect(ctx, x + 1, y + 3, 18, 7, P.metalDark); // impressora
  rect(ctx, x + 2, y + 4, 16, 4, P.metal);
  rect(ctx, x + 14, y + 5, 2, 1, P.mint);
  rect(ctx, x + 4, y, 10, 4, P.paper); // folha
  rect(ctx, x + 5, y + 1, 7, 1, P.inkSoft);
}

/** Vasinho de chão, menor que a planta grande. */
export function drawSmallPlant(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  rect(ctx, x + 2, y + 16, 9, 2, 'rgba(0,0,0,0.3)');
  rect(ctx, x + 2, y + 10, 8, 6, P.pot);
  rect(ctx, x + 1, y + 9, 10, 2, P.potDark);
  rect(ctx, x + 5, y + 1, 2, 9, P.leafDark);
  rect(ctx, x + 1, y + 4, 4, 2, P.leaf);
  rect(ctx, x + 7, y + 3, 4, 2, P.leafHi);
  rect(ctx, x + 2, y, 3, 3, P.leafHi);
  rect(ctx, x + 7, y + 6, 4, 2, P.leaf);
}

/** Tapete pequeno (o da porta): faixa com franja. */
export function drawRunner(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  rect(ctx, x, y, w, h, P.mustardDark);
  rect(ctx, x + 1, y + 1, w - 2, h - 2, P.mustard);
  for (let i = x + 3; i < x + w - 3; i += 4) rect(ctx, i, y + Math.floor(h / 2), 2, 1, P.mustardDark);
  for (let i = x + 1; i < x + w - 1; i += 2) {
    rect(ctx, i, y - 1, 1, 1, P.paper);
    rect(ctx, i, y + h, 1, 1, P.paper);
  }
}
