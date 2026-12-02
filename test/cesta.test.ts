// Guardar a bolinha de papel (só as partes puras): cesta, voo até a lixeira, quem guarda, cansaço e a guarda.

import { describe, expect, it } from 'vitest';
import { computeLayout } from '../web/src/room.ts';
import { lixeiraDe } from '../web/src/bola.ts';
import {
  CANSADO_S, CHUTES_DA_RODADA, CHUTES_SEGUIDOS, Cansaco, ENTRAR_S, FOLGA_CESTA, GUARDA_MAX_S, alvoNaLixeira, escolherGuardador, frenteDaLixeira,
  naCesta, novaGuarda, novoVoo, passoDaGuarda, pontoDoVoo, vooAcabou,
} from '../web/src/cesta.ts';
import { opcoesDaBola, opcoesDaLixeira } from '../web/src/ui/menu.ts';
import type { SessionInfo } from '../shared/types.ts';
import type { Layout } from '../web/src/room.ts';
import { Avatar, World } from '../web/src/actors.ts';
import { Brincadeiras } from '../web/src/brincadeiras.ts';

const layout = computeLayout(1280, 720, 6);
const c = lixeiraDe(layout);

describe('cesta: soltar a bolinha em cima da lixeira', () => {
  it('em cima da lixeira é cesta', () => {
    expect(naCesta(layout, c.x + c.w / 2, c.y + c.h / 2)).toBe(true);
  });
  it('tem folga em volta (não precisa mirar no pixel)', () => {
    expect(naCesta(layout, c.x - FOLGA_CESTA + 1, c.y + 2)).toBe(true);
    expect(naCesta(layout, c.x + c.w + FOLGA_CESTA - 1, c.y + c.h + FOLGA_CESTA - 1)).toBe(true);
    expect(naCesta(layout, c.x + 2, c.y - FOLGA_CESTA)).toBe(true);
  });
  it('longe da lixeira não é', () => {
    expect(naCesta(layout, c.x - FOLGA_CESTA - 3, c.y)).toBe(false);
    expect(naCesta(layout, c.x + 2, c.y + c.h + FOLGA_CESTA + 3)).toBe(false);
    expect(naCesta(layout, layout.W / 2, layout.H / 2)).toBe(false);
  });
});

describe('voo até a lixeira', () => {
  const para = alvoNaLixeira(layout);
  it('sai de onde a bolinha está, sobe em arco e chega na boca', () => {
    const v = novoVoo({ x: 300, y: 200, z: 0 }, para, '+1');
    expect(pontoDoVoo(v, 0)).toMatchObject({ x: 300, y: 200, z: 0, entrando: false });
    const meio = pontoDoVoo(v, v.dur / 2);
    expect(meio.z).toBeGreaterThan(Math.max(0, para.z));
    const fim = pontoDoVoo(v, v.dur);
    expect(fim.x).toBeCloseTo(para.x);
    expect(fim.y).toBeCloseTo(para.y);
    expect(fim.entrando).toBe(true);
  });
  it('depois do arco afunda na lixeira e acaba', () => {
    const v = novoVoo({ x: 300, y: 200, z: 0 }, para, 'CESTA!');
    expect(pontoDoVoo(v, v.dur + ENTRAR_S).z).toBeLessThan(para.z);
    v.t = v.dur + ENTRAR_S / 2;
    expect(vooAcabou(v)).toBe(false);
    v.t = v.dur + ENTRAR_S;
    expect(vooAcabou(v)).toBe(true);
    expect(v.texto).toBe('CESTA!');
  });
  it('a boca fica em cima da lixeira', () => {
    expect(para.x).toBe(c.boca.x);
    // a bolinha (5 px) desenhada em y - z - 5 fica com o topo logo acima da boca
    expect(para.y - para.z - 5).toBe(c.y - 4);
  });
});

describe('quem guarda', () => {
  it('o claudinho de folga mais perto da bolinha', () => {
    const cs = [
      { id: 'longe', x: 500, y: 300, livre: true },
      { id: 'perto', x: 110, y: 100, livre: true },
      { id: 'trabalhando', x: 100, y: 100, livre: false },
    ];
    expect(escolherGuardador(cs, { x: 100, y: 100 })).toBe('perto');
  });
  it('ninguém de folga: ninguém', () => {
    expect(escolherGuardador([{ id: 'a', x: 0, y: 0, livre: false }], { x: 0, y: 0 })).toBeNull();
    expect(escolherGuardador([], { x: 0, y: 0 })).toBeNull();
  });
});

describe('cansaço de quem chuta', () => {
  it(`perde o interesse depois de ${CHUTES_SEGUIDOS} chutes e volta depois de ${CANSADO_S} s`, () => {
    const k = new Cansaco();
    for (let i = 0; i < CHUTES_SEGUIDOS - 1; i++) expect(k.chutou('a', 0).cansou).toBe(false);
    expect(k.cansado('a', 0)).toBe(false);
    expect(k.chutou('a', 1).cansou).toBe(true);
    expect(k.cansado('a', 1)).toBe(true);
    expect(k.cansado('a', 1 + CANSADO_S - 0.1)).toBe(true);
    expect(k.cansado('a', 1 + CANSADO_S)).toBe(false);
    expect(k.cansado('b', 1)).toBe(false);
  });
  it('o gato também cansa', () => {
    const k = new Cansaco();
    for (let i = 0; i < CHUTES_SEGUIDOS; i++) k.chutou('gato', 0);
    expect(k.cansado('gato', 5)).toBe(true);
  });
  it(`com ${CHUTES_DA_RODADA} chutes na rodada é hora de guardar (uma vez só)`, () => {
    const k = new Cansaco();
    const quem = ['a', 'b', 'gato', 'a', 'b', 'gato'];
    const r = quem.map((q, i) => k.chutou(q, i).guardar);
    expect(r).toEqual([false, false, false, false, false, true]);
    expect(k.encerrada).toBe(true);
    expect(k.chutou('c', 7).guardar).toBe(false);
  });
  it('bolinha nova começa rodada nova', () => {
    const k = new Cansaco();
    for (let i = 0; i < CHUTES_DA_RODADA; i++) k.chutou(`q${i}`, 0);
    k.novaRodada();
    expect(k.encerrada).toBe(false);
    expect(k.total).toBe(0);
  });
});

describe('guardar: vai até a bolinha, pega, leva e solta na lixeira', () => {
  const frente = frenteDaLixeira(layout);
  const bola = { x: 300, y: 250 };
  it('indo → pegou → levando → soltou', () => {
    const g = novaGuarda('a');
    expect(passoDaGuarda(g, 0.1, { x: 200, y: 250 }, bola, frente)).toBe('segue');
    expect(g.fase).toBe('indo');
    expect(passoDaGuarda(g, 0.1, { x: 297, y: 250 }, bola, frente)).toBe('pegou');
    expect(g.fase).toBe('levando');
    expect(passoDaGuarda(g, 0.1, { x: 200, y: 200 }, bola, frente)).toBe('segue');
    expect(passoDaGuarda(g, 0.1, { x: frente.x + 3, y: frente.y + 2 }, bola, frente)).toBe('soltou');
  });
  it('levando, não solta só por estar perto da bolinha', () => {
    const g = novaGuarda('a');
    passoDaGuarda(g, 0.1, bola, bola, frente);
    expect(passoDaGuarda(g, 0.1, bola, bola, frente)).toBe('segue');
  });
  it('quem guarda sumiu ou foi trabalhar: desiste', () => {
    expect(passoDaGuarda(novaGuarda('a'), 0.1, null, bola, frente)).toBe('desistiu');
  });
  it(`preso mais de ${GUARDA_MAX_S} s numa fase: desiste`, () => {
    const g = novaGuarda('a');
    let r = 'segue';
    for (let t = 0; t <= GUARDA_MAX_S + 1 && r === 'segue'; t += 0.5) r = passoDaGuarda(g, 0.5, { x: 100, y: 300 }, bola, frente);
    expect(r).toBe('desistiu');
  });
});

describe('menu da bolinha e da lixeira', () => {
  it('bolinha: jogar na lixeira ou mandar alguém guardar', () => {
    expect(opcoesDaBola().map((o) => o.rotulo)).toEqual(['Jogar na lixeira', 'Mandar alguém guardar']);
  });
  it('lixeira: guarda a bolinha que está fora; tira uma quando está guardada', () => {
    expect(opcoesDaLixeira(true).map((o) => o.acao)).toEqual(['guardar']);
    expect(opcoesDaLixeira(false).map((o) => o.acao)).toEqual(['tirar']);
  });
});

describe('na sala: alguém guarda a bolinha de verdade', () => {
  const BAR = { x: 400, y: 660, w: 480, h: 52 };
  const sala: Layout = computeLayout(1280, 720, 12, 72, BAR);
  const sessao = (id: string, state: SessionInfo['state'] = 'PARADO') =>
    ({ id, costume: 'nenhuma', title: id, state, subagents: [], lastActivity: Date.now() - 10 * 60_000 }) as unknown as SessionInfo;
  const STEP = 1 / 60;
  function montar(calm = false, state: SessionInfo['state'] = 'PARADO') {
    const world = new World(sala);
    world.calm = calm;
    const a = new Avatar(sessao('um', state), sala.grid.randomFree(() => 0.6, sala.wallH + 30));
    world.avatars.set(a.id, a);
    world.assignDesk(a);
    a.mode = state === 'PARADO' ? 'livre' : 'mesa';
    const b = new Brincadeiras(world);
    b.tirarDaLixeira();
    return { world, a, b };
  }
  const rodar = (world: World, b: Brincadeiras, s: number, ate: () => boolean) => {
    for (let t = 0; t < s; t += STEP) {
      for (const x of world.avatars.values()) x.step(STEP, world);
      b.step(STEP);
      if (ate()) return t;
    }
    return Infinity;
  };

  it('vai até a bolinha, pega, leva e a bolinha entra na lixeira', () => {
    const { world, b } = montar();
    rodar(world, b, 3, () => false); // a bolinha sai e para
    const r = b.mandarGuardar();
    expect(r?.quem).toBe('um');
    let carregou = false;
    const t = rodar(world, b, 40, () => {
      if (b.bola?.carregada) carregou = true;
      return !b.bola;
    });
    expect(carregou).toBe(true);
    expect(t).toBeLessThan(40);
    expect(world.particles.some((p) => p.kind === 'texto' && p.glyph === '+1')).toBe(true);
  });

  it('ninguém de folga: a bolinha vai sozinha para a lixeira', () => {
    const { world, b } = montar(false, 'TRABALHANDO');
    rodar(world, b, 3, () => false);
    expect(b.mandarGuardar()).toEqual({ quem: null });
    expect(b.bolaFora).toBe(false);
    expect(rodar(world, b, 3, () => !b.bola)).toBeLessThan(3);
  });

  it('movimento reduzido: guardada na hora, sem voo nem texto', () => {
    const { world, b } = montar(true);
    expect(b.mandarGuardar()).toEqual({ quem: 'um' });
    expect(b.bola).toBeNull();
    expect(world.particles.length).toBe(0);
  });

  it('cesta: soltar em cima da lixeira faz a bolinha entrar com "CESTA!"', () => {
    const { world, b } = montar();
    const c2 = lixeiraDe(sala);
    b.pegarBola(c2.boca.x, c2.y, 0);
    expect(b.encestar()).toBe(true);
    rodar(world, b, 3, () => !b.bola);
    expect(b.bola).toBeNull();
    expect(world.particles.some((p) => p.glyph === 'CESTA!')).toBe(true);
  });
});
