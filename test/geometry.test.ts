import { describe, expect, it } from 'vitest';
import {
  HEADER_H,
  KEEP_VISIBLE_X,
  MIN_H,
  MIN_W,
  STORAGE_KEY,
  centered,
  clampGeo,
  isMobile,
  loadSaved,
  maxSize,
  moveGeo,
  parseGeo,
  resizeGeo,
  restoreGeo,
  saveGeo,
  serializeGeo,
} from '../web/src/ui/geometry.ts';

const VP = { w: 1280, h: 720 };

describe('centralizar', () => {
  it('tamanho padrão no meio da tela', () => {
    const g = centered(VP);
    expect(g.w).toBe(720);
    expect(g.h).toBe(Math.floor(720 * 0.86)); // 619: o padrão de 680 não cabe em 86vh
    expect(g.x).toBe((1280 - 720) / 2);
    expect(g.y).toBe(Math.round((720 - g.h) / 2));
  });

  it('em tela grande fica no padrão, não no máximo', () => {
    expect(centered({ w: 2560, h: 1440 })).toMatchObject({ w: 720, h: 680, x: 920, y: 380 });
  });
});

describe('caber na tela', () => {
  it('respeita mínimo e máximo', () => {
    expect(clampGeo({ x: 10, y: 10, w: 100, h: 100 }, VP)).toMatchObject({ w: MIN_W, h: MIN_H });
    const max = maxSize(VP);
    expect(clampGeo({ x: 0, y: 0, w: 5000, h: 5000 }, VP)).toMatchObject({ w: max.w, h: max.h });
    expect(max).toEqual({ w: Math.floor(1280 * 0.92), h: Math.floor(720 * 0.86) });
  });

  it('a barra fica sempre alcançável', () => {
    const left = clampGeo({ x: -5000, y: -50, w: 600, h: 400 }, VP);
    expect(left.y).toBe(0);
    expect(left.x + left.w).toBe(KEEP_VISIBLE_X);
    const right = clampGeo({ x: 5000, y: 5000, w: 600, h: 400 }, VP);
    expect(right.x).toBe(VP.w - KEEP_VISIBLE_X);
    expect(right.y).toBe(VP.h - HEADER_H);
  });

  it('numa tela menor que o mínimo, a janela cabe na tela', () => {
    const g = clampGeo({ x: 0, y: 0, w: 600, h: 600 }, { w: 400, h: 300 });
    expect(g.w).toBeLessThanOrEqual(400);
    expect(g.h).toBeLessThanOrEqual(300);
  });
});

describe('arrastar e redimensionar', () => {
  const start = { x: 100, y: 100, w: 600, h: 400 };

  it('arrastar move e prende na tela', () => {
    expect(moveGeo(start, 50, 20, VP)).toEqual({ ...start, x: 150, y: 120 });
    expect(moveGeo(start, 0, -500, VP).y).toBe(0);
  });

  it('borda direita só muda a largura; de baixo só a altura; o canto as duas', () => {
    expect(resizeGeo(start, 'direita', 40, 40, VP)).toEqual({ ...start, w: 640 });
    expect(resizeGeo(start, 'baixo', 40, 40, VP)).toEqual({ ...start, h: 440 });
    expect(resizeGeo(start, 'canto', 40, 40, VP)).toEqual({ ...start, w: 640, h: 440 });
  });

  it('não encolhe abaixo do mínimo nem passa da borda da tela', () => {
    expect(resizeGeo(start, 'canto', -1000, -1000, VP)).toMatchObject({ w: MIN_W, h: MIN_H });
    const g = resizeGeo({ x: 800, y: 350, w: 420, h: 320 }, 'canto', 1000, 1000, VP);
    expect(g).toMatchObject({ w: 480, h: 370 });
    expect(g.x + g.w).toBeLessThanOrEqual(VP.w);
    expect(g.y + g.h).toBeLessThanOrEqual(VP.h);
  });
});

describe('lembrar', () => {
  it('guarda e devolve a mesma posição', () => {
    const g = { x: 33, y: 44, w: 555, h: 444 };
    expect(parseGeo(serializeGeo(g))).toEqual(g);
    expect(restoreGeo(serializeGeo(g), VP)).toEqual(g);
  });

  it('sem nada guardado, ou guardado estragado, abre no meio', () => {
    for (const bad of [null, '', '{x', '[]', '{"x":1,"y":2,"w":"a","h":3}', '{"x":1,"y":2,"w":0,"h":3}', 'null']) {
      expect(restoreGeo(bad, VP), String(bad)).toEqual(centered(VP));
    }
  });

  it('o que não cabe mais depois de a janela do navegador encolher é ajustado', () => {
    const saved = serializeGeo({ x: 1500, y: 900, w: 1100, h: 700 });
    const small = { w: 1000, h: 600 };
    const g = restoreGeo(saved, small);
    expect(g.w).toBeLessThanOrEqual(maxSize(small).w);
    expect(g.h).toBeLessThanOrEqual(maxSize(small).h);
    expect(g.x + g.w).toBeLessThanOrEqual(small.w);
    expect(g.y + g.h).toBeLessThanOrEqual(small.h);
    expect(g.y).toBeLessThanOrEqual(small.h - HEADER_H);
  });

  it('localStorage que lança não quebra nada', () => {
    const broken = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    expect(loadSaved(broken)).toBeNull();
    expect(saveGeo(broken, centered(VP))).toBe(false);
    expect(loadSaved(undefined)).toBeNull();
  });

  it('grava na chave da sala', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(saveGeo(storage, { x: 1, y: 2, w: 500, h: 400 })).toBe(true);
    expect(mem.has(STORAGE_KEY)).toBe(true);
    expect(restoreGeo(loadSaved(storage), VP)).toEqual({ x: 1, y: 2, w: 500, h: 400 });
  });
});

it('até 640 px de largura é celular', () => {
  expect(isMobile({ w: 375, h: 812 })).toBe(true);
  expect(isMobile({ w: 640, h: 800 })).toBe(true);
  expect(isMobile({ w: 641, h: 800 })).toBe(false);
});
