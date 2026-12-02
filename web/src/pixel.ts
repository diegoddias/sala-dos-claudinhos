// Desenho de pixel a partir de linhas de texto (um caractere por pixel), guardado em cache. Usado pelas
// brincadeiras da sala (gato, bola, lixeira, mural).

const cache = new Map<string, HTMLCanvasElement>();

/** Canvas do tamanho do desenho; `espelhar` vira na horizontal (o gato olhando para o outro lado). */
export function mapaDePixels(chave: string, linhas: readonly string[], cores: Record<string, string>, espelhar = false): HTMLCanvasElement {
  const k = `${chave}|${espelhar ? 1 : 0}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const w = Math.max(...linhas.map((l) => l.length));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = linhas.length;
  const ctx = c.getContext('2d')!;
  linhas.forEach((linha, y) => {
    for (let x = 0; x < linha.length; x++) {
      const cor = cores[linha[x]];
      if (!cor) continue;
      ctx.fillStyle = cor;
      ctx.fillRect(espelhar ? w - 1 - x : x, y, 1, 1);
    }
  });
  cache.set(k, c);
  return c;
}

export function retangulo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cor: string): void {
  ctx.fillStyle = cor;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
