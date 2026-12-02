// Arrastar o claudinho mais de 3 vezes deixa ele bravo.

import { describe, expect, it } from 'vitest';
import { CALM_TEMPER, TEMPER_DROPS, TEMPER_MS, TEMPER_WINDOW_MS, angryLeft, isAngry, temperDrop, type Temper } from '../web/src/drag.ts';

function dropsAt(times: number[], s: Temper = CALM_TEMPER): Temper {
  return times.reduce((acc, t) => temperDrop(acc, t), s);
}

describe('braveza de tanto ser arrastado', () => {
  it('3 solturas não bastam', () => {
    const s = dropsAt([0, 1000, 2000]);
    expect(isAngry(s, 2000)).toBe(false);
    expect(s.drops).toHaveLength(3);
  });

  it(`a ${TEMPER_DROPS}ª soltura dentro da janela deixa bravo por ${TEMPER_MS} ms`, () => {
    const s = dropsAt([0, 1000, 2000, 3000]);
    expect(isAngry(s, 3000)).toBe(true);
    expect(angryLeft(s, 3000)).toBe(TEMPER_MS);
    expect(isAngry(s, 3000 + TEMPER_MS - 1)).toBe(true);
    expect(isAngry(s, 3000 + TEMPER_MS)).toBe(false);
    expect(angryLeft(s, 3000 + TEMPER_MS + 50)).toBe(0);
  });

  it('solturas mais velhas que a janela não contam', () => {
    const s = dropsAt([0, 1000, 2000, TEMPER_WINDOW_MS + 500]);
    expect(isAngry(s, TEMPER_WINDOW_MS + 500)).toBe(false);
    expect(s.drops).toEqual([1000, 2000, TEMPER_WINDOW_MS + 500]);
  });

  it('arrasto novo enquanto bravo renova o tempo', () => {
    let s = dropsAt([0, 1000, 2000, 3000]);
    s = temperDrop(s, 9000);
    expect(isAngry(s, 9000 + TEMPER_MS - 1)).toBe(true);
    expect(angryLeft(s, 9000)).toBe(TEMPER_MS);
  });

  it('depois de esfriar o contador zerou: precisa de outras 4', () => {
    let s = dropsAt([0, 1000, 2000, 3000]);
    const cool = 3000 + TEMPER_MS;
    s = dropsAt([cool + 1, cool + 2, cool + 3], s);
    expect(isAngry(s, cool + 3)).toBe(false);
    s = temperDrop(s, cool + 4);
    expect(isAngry(s, cool + 4)).toBe(true);
  });

  it('calmo não é bravo', () => {
    expect(isAngry(CALM_TEMPER, 0)).toBe(false);
    expect(angryLeft(CALM_TEMPER, 123)).toBe(0);
  });
});
