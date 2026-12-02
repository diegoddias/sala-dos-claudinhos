// Foto da equipe: um print do canvas da sala numa moldura de polaroid com a data e a hora, baixado como PNG
// pelo navegador. Nada sai do computador: o arquivo é montado aqui e salvo pelo download do próprio navegador.

import { drawText, measure } from './font.ts';
import { P } from './palette.ts';

const dois = (n: number) => String(n).padStart(2, '0');

/** Nome do arquivo: sala-dos-claudinhos-AAAA-MM-DD-HHhMM.png (hora local). */
export function nomeDaFoto(d: Date): string {
  return `sala-dos-claudinhos-${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}-${dois(d.getHours())}h${dois(d.getMinutes())}.png`;
}

/** A legenda da polaroid: "SALA DOS CLAUDINHOS · 01/12/2026 16:20". */
export function legendaDaFoto(d: Date): string {
  return `SALA DOS CLAUDINHOS - ${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** Medidas da moldura para uma foto de w×h: borda dos lados e de cima, faixa de baixo e o tamanho da letra. */
export function medidasDaMoldura(w: number, h: number): { borda: number; baixo: number; letra: number; W: number; H: number } {
  const borda = Math.max(8, Math.round(Math.min(w, h) * 0.04));
  const letra = Math.max(1, Math.round(Math.min(w, h) / 260));
  const baixo = Math.max(borda * 3, 7 * letra + borda * 2);
  return { borda, baixo, letra, W: w + borda * 2, H: h + borda + baixo };
}

/** Monta a polaroid: papel creme, sombra da foto, a foto e a legenda escrita à mão (fonte da sala). */
export function montarPolaroid(foto: CanvasImageSource & { width: number; height: number }, d: Date): HTMLCanvasElement {
  const m = medidasDaMoldura(foto.width, foto.height);
  const c = document.createElement('canvas');
  c.width = m.W;
  c.height = m.H;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#f6f1e4';
  ctx.fillRect(0, 0, m.W, m.H);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(m.borda + 2, m.borda + 2, foto.width, foto.height);
  ctx.drawImage(foto, m.borda, m.borda);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(m.borda - 0.5, m.borda - 0.5, foto.width + 1, foto.height + 1);
  // foto pequena: só a data e a hora (o nome da sala não cabe)
  const cheia = legendaDaFoto(d);
  const texto = measure(cheia) * m.letra <= m.W - 2 * m.borda ? cheia : cheia.replace(/^SALA DOS CLAUDINHOS - /, '');
  const tw = measure(texto) * m.letra;
  const ty = m.borda + foto.height + Math.round((m.baixo - 7 * m.letra) / 2);
  drawText(ctx, texto, Math.round((m.W - tw) / 2), ty, P.inkSoft, m.letra);
  return c;
}

/** Baixa o canvas como PNG pelo navegador (um link com `download`, sem enviar nada). */
export function baixarPng(c: HTMLCanvasElement, nome: string): Promise<void> {
  return new Promise((resolve, reject) => {
    c.toBlob((blob) => {
      if (!blob) return reject(new Error('o navegador não montou a imagem'));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nome;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      resolve();
    }, 'image/png');
  });
}

/** Flash branco rápido por cima da sala (nenhum com movimento reduzido). */
export function flash(reduzido: boolean): void {
  if (reduzido) return;
  const f = document.createElement('div');
  f.className = 'flash-foto';
  f.setAttribute('aria-hidden', 'true');
  document.body.appendChild(f);
  f.addEventListener('animationend', () => f.remove());
  setTimeout(() => f.remove(), 800);
}
