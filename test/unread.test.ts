import { describe, expect, it } from 'vitest';
import {
  SEEN_KEY, attentionCount, isUnread, loadSeen, markSeen, newlyUnread, pageTitle, pruneSeen, saveSeen, seedSeen, type Seen,
} from '../web/src/unread.ts';

type S = { id: string; ultimaRespostaEm?: number; state: 'TRABALHANDO' | 'DUVIDA' | 'PARADO' };
const s = (id: string, ultimaRespostaEm: number | undefined, state: S['state'] = 'PARADO'): S => ({ id, ultimaRespostaEm, state });

function memStore(initial?: string) {
  const m = new Map<string, string>();
  if (initial !== undefined) m.set(SEEN_KEY, initial);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe('pontinho azul: visto e não lido', () => {
  it('primeira visita: tudo o que está na sala conta como visto (sem enxurrada de pontos)', () => {
    const list = [s('a', 100), s('b', 200, 'DUVIDA'), s('c', undefined)];
    const seen = seedSeen(null, list);
    expect(seen).toEqual({ a: 100, b: 200, c: 0 });
    expect(list.filter((x) => isUnread(x, seen))).toEqual([]);
    expect(attentionCount(list, seen)).toBe(1); // só a dúvida
  });

  it('resposta nova depois do visto acende; abrir o crachá apaga', () => {
    let seen: Seen = { a: 100 };
    const a = s('a', 150);
    expect(isUnread(a, seen)).toBe(true);
    seen = markSeen(seen, a);
    expect(seen.a).toBe(150);
    expect(isUnread(a, seen)).toBe(false);
    expect(markSeen(seen, a)).toBe(seen); // nada muda: mesmo objeto
  });

  it('quem chega na sala depois entra como visto até a resposta que já tem', () => {
    const before: Seen = { a: 100 };
    const seen = seedSeen(before, [s('a', 100), s('novo', 500)]);
    expect(seen).toEqual({ a: 100, novo: 500 });
    expect(before).toEqual({ a: 100 }); // não muta
    expect(seedSeen(seen, [s('a', 300)])).toBe(seen); // ninguém novo: mesmo objeto
    expect(isUnread(s('novo', 500), seen)).toBe(false);
    expect(isUnread(s('novo', 501), seen)).toBe(true);
  });

  it('sem resposta, ou trabalhando de novo, não mostra o ponto', () => {
    const seen: Seen = { a: 100 };
    expect(isUnread(s('a', undefined), seen)).toBe(false);
    expect(isUnread(s('a', 200, 'TRABALHANDO'), seen)).toBe(false);
    expect(isUnread(s('desconhecido', 200), seen)).toBe(false);
  });

  it('vez que terminou com pergunta: dúvida e não lida contam uma vez só no título', () => {
    const seen: Seen = { a: 100, b: 100, c: 100 };
    const list = [s('a', 200, 'DUVIDA'), s('b', 200), s('c', 100, 'DUVIDA'), s('d', 50)];
    expect(attentionCount(list, { ...seen, d: 50 })).toBe(3);
    expect(pageTitle(3)).toBe('(3) Sala dos Claudinhos');
    expect(pageTitle(0)).toBe('Sala dos Claudinhos');
  });

  it('newlyUnread só traz quem acendeu agora', () => {
    expect(newlyUnread(new Set(['a']), new Set(['a', 'b']))).toEqual(['b']);
    expect(newlyUnread(new Set(['a', 'b']), new Set(['a']))).toEqual([]);
  });

  it('pruneSeen só corta com folga e mantém quem existe', () => {
    const small: Seen = { a: 1, x: 2 };
    expect(pruneSeen(small, new Set(['a']))).toBe(small);
    const big: Seen = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`k${i}`, i]));
    expect(pruneSeen(big, new Set(['k1', 'k399']))).toEqual({ k1: 1, k399: 399 });
  });
});

describe('pontinho azul: armazenamento', () => {
  it('nada guardado = primeira visita (null)', () => {
    expect(loadSeen(memStore())).toBeNull();
    expect(loadSeen(null)).toBeNull();
  });

  it('grava e lê de volta, descartando valores fora do formato', () => {
    const st = memStore();
    saveSeen({ a: 10 }, st);
    expect(loadSeen(st)).toEqual({ a: 10 });
    expect(loadSeen(memStore('{"a":1,"b":"x","c":null}'))).toEqual({ a: 1 });
    expect(loadSeen(memStore('não é json'))).toBeNull();
    expect(loadSeen(memStore('[1,2]'))).toBeNull();
  });

  it('armazenamento que explode não derruba a sala', () => {
    const boom = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('cheio'); } };
    expect(loadSeen(boom)).toBeNull();
    expect(() => saveSeen({ a: 1 }, boom)).not.toThrow();
  });
});
