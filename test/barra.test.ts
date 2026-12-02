// Barra de controles recolhível: o chão bloqueado e a faixa de baixo seguem o tamanho da barra (só o
// botão do canto, recolhida; a bandeja inteira, aberta), quem estava embaixo dela sai andando e o
// estado fica guardado no navegador.

import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../shared/types.ts';
import { CELL, computeLayout, faixaDaBarra, sobABarra, trocarBarra, type Box, type Layout } from '../web/src/room.ts';
import { Avatar, World } from '../web/src/actors.ts';
import { CHAVE_BARRA, gravarBarraAberta, lerBarraAberta } from '../web/src/ui/barra.ts';

// como o CSS põe a barra na paisagem (px de tela, já com a folga de 4 px de cada lado): a bandeja aberta
// e, recolhida, só o botão do canto. As duas têm a mesma altura.
const aberta = (w: number, h: number): Box => ({ x: w - 600, y: h - 64, w: 596, h: 60 });
const recolhida = (w: number, h: number): Box => ({ x: w - 64, y: h - 64, w: 60, h: 60 });
/** main.ts: altura da barra + 8 */
const reservaDe = (h: number, b: Box) => h - (b.y + 4) + 8;

/** Células bloqueadas da grade, para comparar duas salas. */
function bloqueadas(l: Layout): number {
  return l.grid.blocked.reduce((n, v) => n + v, 0);
}
function livre(l: Layout, x: number, y: number): boolean {
  return l.grid.free(Math.floor(x / CELL), Math.floor(y / CELL));
}

function session(id: string): SessionInfo {
  return { id, costume: 'nenhuma', title: id, state: 'PARADO', subagents: [], lastActivity: Date.now() } as unknown as SessionInfo;
}

describe('paisagem: a faixa de baixo é a mesma, aberta ou recolhida', () => {
  it.each([[1280, 720, 6], [1920, 1080, 12], [1366, 768, 18]])('%ix%i com %i mesas: as mesas não mudam de lugar', (w, h, n) => {
    const a = aberta(w, h);
    const r = recolhida(w, h);
    expect(reservaDe(h, a)).toBe(reservaDe(h, r));
    const la = computeLayout(w, h, n, reservaDe(h, a), a);
    const lr = computeLayout(w, h, n, reservaDe(h, r), r);
    expect(lr.desks).toEqual(la.desks);
    expect(lr.scale).toBe(la.scale);
  });

  it('recolhida, o chão à esquerda do botão fica livre; aberta, volta a ser bloqueado', () => {
    const l = computeLayout(1280, 720, 6, reservaDe(720, aberta(1280, 720)), aberta(1280, 720));
    const antes = bloqueadas(l);
    const sob = faixaDaBarra(l)!;
    // um ponto embaixo da bandeja, longe do botão do canto
    const p = { x: sob.x + 20, y: sob.y + 2 };
    expect(sobABarra(l, p)).toBe(true);
    expect(livre(l, p.x, p.y)).toBe(false);

    expect(trocarBarra(l, recolhida(1280, 720))).toBe(true);
    expect(sobABarra(l, p)).toBe(false);
    expect(livre(l, p.x, p.y)).toBe(true);
    expect(bloqueadas(l)).toBeLessThan(antes);
    // o botão continua bloqueado
    const botao = faixaDaBarra(l)!;
    expect(livre(l, botao.x + botao.w / 2, botao.y + 2)).toBe(false);

    expect(trocarBarra(l, aberta(1280, 720))).toBe(true);
    expect(livre(l, p.x, p.y)).toBe(false);
    expect(bloqueadas(l)).toBe(antes);
  });

  it('a mesma caixa não mexe em nada; a grade é a mesma (quem a guardou vê o chão novo)', () => {
    const l = computeLayout(1280, 720, 6, reservaDe(720, aberta(1280, 720)), aberta(1280, 720));
    const grade = l.grid;
    expect(trocarBarra(l, aberta(1280, 720))).toBe(false);
    expect(trocarBarra(l, recolhida(1280, 720))).toBe(true);
    expect(l.grid).toBe(grade);
  });

  it('trocar a barra dá o mesmo chão que montar a sala do zero com ela', () => {
    const l = computeLayout(1280, 720, 6, reservaDe(720, aberta(1280, 720)), aberta(1280, 720));
    trocarBarra(l, recolhida(1280, 720));
    const zero = computeLayout(1280, 720, 6, reservaDe(720, recolhida(1280, 720)), recolhida(1280, 720));
    expect(l.controls).toEqual(zero.controls);
    expect([...l.grid.blocked]).toEqual([...zero.grid.blocked]);
  });
});

describe('celular: a barra aberta ocupa duas linhas e a faixa de baixo acompanha', () => {
  // 375×812: recolhida é só o botão no canto; aberta, a largura toda em duas linhas
  const botao: Box = { x: 375 - 8 - 60 - 4, y: 812 - 8 - 60 - 4, w: 64, h: 64 };
  const bandeja: Box = { x: 4, y: 812 - 132, w: 367, h: 128 };

  it('recolhida, a copa desce para o chão que a barra largou e continua acima do botão', () => {
    const lr = computeLayout(375, 812, 6, reservaDe(812, botao), botao);
    const la = computeLayout(375, 812, 6, reservaDe(812, bandeja), bandeja);
    expect(lr.orientation).toBe('retrato');
    expect(reservaDe(812, botao)).toBeLessThan(reservaDe(812, bandeja));
    expect(lr.lounge!.y + lr.lounge!.h).toBeGreaterThan(la.lounge!.y + la.lounge!.h);
    expect(lr.lounge!.y + lr.lounge!.h).toBeLessThanOrEqual(lr.controls!.y);
    expect(la.lounge!.y + la.lounge!.h).toBeLessThanOrEqual(la.controls!.y);
  });
});

describe('a barra abriu em cima de alguém', () => {
  const l = computeLayout(1280, 720, 6, reservaDe(720, aberta(1280, 720)), recolhida(1280, 720));

  it('quem está parado embaixo dela vai para o chão livre; quem está longe fica', () => {
    const world = new World(l);
    const sob = { x: 1280 / l.scale - 120, y: l.H - 10 };
    const longe = { x: 200, y: l.wallH + 40 };
    const a = new Avatar(session('a'), sob);
    const b = new Avatar(session('b'), longe);
    a.mode = b.mode = 'livre';
    world.avatars.set(a.id, a);
    world.avatars.set(b.id, b);
    expect(sobABarra(l, sob)).toBe(false);

    trocarBarra(l, aberta(1280, 720));
    expect(sobABarra(l, sob)).toBe(true);
    world.saiDeBaixoDaBarra();
    expect(a.path.length).toBeGreaterThan(0);
    const fim = a.path[a.path.length - 1];
    expect(sobABarra(l, fim)).toBe(false);
    expect(livre(l, fim.x, fim.y)).toBe(true);
    expect(b.path).toEqual([]);
  });

  it('quem ia para baixo dela muda o destino para o chão livre mais perto', () => {
    const world = new World(computeLayout(1280, 720, 6, reservaDe(720, aberta(1280, 720)), recolhida(1280, 720)));
    const m = world.layout;
    const a = new Avatar(session('a'), { x: 200, y: m.wallH + 40 });
    a.mode = 'livre';
    world.avatars.set(a.id, a);
    a.go(world, { x: 1280 / m.scale - 120, y: m.H - 10 });
    trocarBarra(m, aberta(1280, 720));
    world.saiDeBaixoDaBarra();
    const fim = a.path[a.path.length - 1];
    expect(sobABarra(m, fim)).toBe(false);
    // o caminho todo passa pelo chão livre
    for (const p of a.path.slice(0, -1)) expect(sobABarra(m, p), `${p.x},${p.y}`).toBe(false);
  });
});

describe('o estado da barra fica no navegador', () => {
  function memoria(): Storage {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
  }

  it('começa recolhida e lembra o que ficou', () => {
    const s = memoria();
    expect(lerBarraAberta(s)).toBe(false);
    gravarBarraAberta(s, true);
    expect(s.getItem(CHAVE_BARRA)).toBe('1');
    expect(lerBarraAberta(s)).toBe(true);
    gravarBarraAberta(s, false);
    expect(lerBarraAberta(s)).toBe(false);
  });

  it('sem armazenamento (bloqueado ou aba anônima) fica recolhida e não quebra', () => {
    const quebrado = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
    } as unknown as Storage;
    expect(lerBarraAberta(quebrado)).toBe(false);
    expect(() => gravarBarraAberta(quebrado, true)).not.toThrow();
    expect(lerBarraAberta(null)).toBe(false);
  });
});
