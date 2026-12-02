import { describe, expect, it } from 'vitest';
import { chipScale, chipSize, chipText, overlaps, placeLabels, SHORT_CHARS, type LabelReq } from '../web/src/labels.ts';

const B = { w: 800, h: 600 };
const req = (id: string, x: number, y: number, priority = 1, extra: Partial<LabelReq> = {}): LabelReq => ({ id, x, y, w: 100, h: 20, priority, ...extra });

describe('placeLabels', () => {
  it('mantém a posição pedida quando não há conflito', () => {
    const out = placeLabels([req('a', 100, 100), req('b', 400, 100)], B);
    expect(out.get('a')).toEqual({ x: 50, y: 100, w: 100, h: 20 });
    expect(out.get('b')).toEqual({ x: 350, y: 100, w: 100, h: 20 });
  });

  it('desloca a de menor prioridade quando duas plaquinhas se cobririam', () => {
    const out = placeLabels([req('folga', 100, 100, 1), req('duvida', 110, 102, 5)], B);
    const a = out.get('duvida')!;
    const b = out.get('folga')!;
    expect(a).toEqual({ x: 60, y: 102, w: 100, h: 20 });
    expect(b).not.toBeNull();
    expect(overlaps(a, b)).toBe(false);
  });

  it('esconde quem não acha lugar, mas nunca quem é forçado', () => {
    const many = Array.from({ length: 30 }, (_, i) => req(`n${i}`, 100, 100, 1));
    many.push(req('sel', 100, 100, 0, { force: true }));
    const out = placeLabels(many, B);
    const shown = [...out.values()].filter(Boolean);
    expect(shown.length).toBeLessThan(31);
    expect(out.get('sel')).not.toBeNull();
    // as que aparecem (fora a forçada) não se cobrem
    const free = [...out.entries()].filter(([id, r]) => r && id !== 'sel').map(([, r]) => r!);
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) expect(overlaps(free[i], free[j])).toBe(false);
  });

  it('não cobre áreas bloqueadas e fica dentro da tela', () => {
    const out = placeLabels([req('a', 790, 590)], B, [{ x: 0, y: 560, w: 800, h: 40 }]);
    const r = out.get('a')!;
    expect(r.x + r.w).toBeLessThanOrEqual(B.w);
    expect(r.y + r.h).toBeLessThanOrEqual(560);
  });
});

describe('plaquinha', () => {
  const title = 'Implementar o painel ao vivo da Supervisão no OP';

  it('normal: nome da lista, senão apelido, senão título, cortados em 14', () => {
    expect(chipText({ title, ponteNome: 'painel' }, false)).toBe('painel');
    expect(chipText({ title, ponteNome: 'um nome comprido demais aqui' }, false)).toBe('um nome compr…');
    expect(chipText({ title, apelido: 'supervisão' }, false)).toBe('supervisão');
    expect(chipText({ title }, false)).toBe('Implementar o…');
    expect([...chipText({ title }, false)].length).toBeLessThanOrEqual(SHORT_CHARS);
  });

  it('com o mouse em cima: o título inteiro (ou o apelido), até 40', () => {
    expect(chipText({ title, ponteNome: 'painel' }, true)).toBe('Implementar o painel ao vivo da Supervi…');
    expect(chipText({ title: 'curto', ponteNome: 'x' }, true)).toBe('curto');
    expect(chipText({ title, apelido: 'supervisão' }, true)).toBe('supervisão');
  });

  it('nunca menos de 2 px CSS por ponto; não cresce tanto em tela grande', () => {
    expect(chipScale(3, 1)).toBe(2); // 1280×720
    expect(chipScale(7, 1)).toBe(2);
    expect(chipScale(2, 2)).toBe(4);
    expect(chipScale(7, 2)).toBe(4);
  });

  it('é mais fina e mais estreita que antes', () => {
    const L = 2;
    const units = 14 * 6 - 1; // 14 caracteres
    const { w, h } = chipSize(units, L);
    expect(h).toBe(22); // antes: (11 + 1) * 2 = 24
    expect(w).toBe((units + 5) * L); // antes: + 8
    expect(chipSize(units, L, 10).w).toBe(w + 10);
  });
});
