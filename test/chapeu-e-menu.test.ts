// Tirar o chapéu e jogar no chão (ele vai buscar e põe de volta), os enfeites do menu do botão direito (carinho,
// café, chacoalhar, sofá, mesa) e a montagem das opções do menu.

import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../shared/types.ts';
import { COSTUMES } from '../shared/costume.ts';
import { computeLayout, type Layout } from '../web/src/room.ts';
import { AWAKE_SECONDS, Avatar, ERRAND_SECONDS, World } from '../web/src/actors.ts';
import { CALM_TEMPER, TEMPER_MS, isAngry } from '../web/src/drag.ts';
import { HAT_BOX, HAT_FALL, HAT_SURPRISE, Hat, hasHat, onFloorHat, onHat, pickHat, type HatHit } from '../web/src/hat.ts';
import { opcoesDoAgente, opcoesDoClaudinho, posicionar, proximo, type EstadoDoClaudinho } from '../web/src/ui/menu.ts';

const BAR = { x: 400, y: 660, w: 480, h: 52 };
const layout: Layout = computeLayout(1280, 720, 12, 72, BAR);

function session(id: string, costume = 'cartola', state: SessionInfo['state'] = 'PARADO', lastActivity = Date.now()): SessionInfo {
  return { id, costume, title: id, state, subagents: [], lastActivity } as unknown as SessionInfo;
}

function setup(costume = 'cartola', state: SessionInfo['state'] = 'PARADO', calm = false): { world: World; a: Avatar } {
  const world = new World(layout);
  world.calm = calm;
  const at = layout.grid.randomFree(() => 0.4, layout.wallH + 10);
  const a = new Avatar(session('um', costume, state), at);
  world.avatars.set(a.id, a);
  world.assignDesk(a);
  a.mode = 'livre';
  return { world, a };
}

const STEP = 1 / 60;
function run(world: World, seconds: number, until?: () => boolean): void {
  for (let t = 0; t < seconds; t += STEP) {
    for (const a of world.avatars.values()) a.step(STEP, world);
    world.stepParticles(STEP);
    if (until?.()) return;
  }
}
/** linha de cima da cabeça, como o headTop de main.ts */
const top = (a: Avatar) => a.y - 16 - a.lift;

describe('área do chapéu', () => {
  const h: HatHit = { id: 'a', x: 100, top: 80, costume: 'cartola' };

  it('só as fantasias da cabeça têm chapéu', () => {
    for (const c of ['capacete', 'gorro', 'chapeu-festa', 'cartola', 'boina', 'bone', 'coroa', 'headset', 'antena']) expect(hasHat(c)).toBe(true);
    for (const c of ['nenhuma', 'gravata', 'maquininha', 'agente']) expect(hasHat(c)).toBe(false);
    // toda fantasia de cabeça da lista tem caixa
    for (const c of COSTUMES) if (hasHat(c)) expect(HAT_BOX[c]).toBeDefined();
  });

  it('acima da cabeça, dentro do desenho do chapéu, pega o chapéu', () => {
    expect(onHat(h, 100, 75)).toBe(true);
    expect(onHat(h, 100, 80 - HAT_BOX.cartola.up)).toBe(true);
    expect(onHat(h, 100 + HAT_BOX.cartola.left, 80)).toBe(true);
  });

  it('nunca entra no corpo: de 1 px abaixo do topo da cabeça para baixo é o claudinho', () => {
    for (const c of Object.keys(HAT_BOX)) {
      const hh = { ...h, costume: c };
      expect(onHat(hh, 100, 81), c).toBe(false);
      expect(onHat(hh, 100, 90), c).toBe(false);
    }
    // headset, antena, coroa e chapéu de festa não cobrem a linha de cima: ela fica com o corpo
    expect(onHat({ ...h, costume: 'headset' }, 100, 80)).toBe(false);
    expect(onHat({ ...h, costume: 'headset' }, 100, 78)).toBe(true);
  });

  it('longe do chapéu, nada', () => {
    expect(onHat(h, 100, 60)).toBe(false);
    expect(onHat(h, 120, 75)).toBe(false);
    expect(onHat({ ...h, costume: 'nenhuma' }, 100, 75)).toBe(false);
  });

  it('dois chapéus no mesmo ponto: ganha quem está mais na frente', () => {
    const atras: HatHit = { id: 'atras', x: 100, top: 70, costume: 'cartola' };
    const frente: HatHit = { id: 'frente', x: 102, top: 74, costume: 'cartola' };
    expect(pickHat(100, 70, [atras, frente])).toBe('frente');
    expect(pickHat(100, 70, [])).toBeNull();
  });

  it('chapéu caído no chão também se pega', () => {
    expect(onFloorHat('cartola', 200, 300, 200, 296)).toBe(true);
    expect(onFloorHat('cartola', 200, 300, 200, 280)).toBe(false);
    expect(onFloorHat('nenhuma', 200, 300, 200, 296)).toBe(false);
  });
});

describe('fases do chapéu', () => {
  it('cabeça → mão → caindo → chão, com o pouso avisado uma vez', () => {
    const h = new Hat();
    expect(h.onHead).toBe(true);
    expect(h.take(10, 10)).toBe(true);
    expect(h.phase).toBe('mao');
    expect(h.surprised).toBe(true);
    expect(h.drop(10, 0, 30, 40, false)).toBeNull();
    expect(h.phase).toBe('caindo');
    // no meio da queda está entre a mão e o chão
    h.step(HAT_FALL / 2, false);
    const mid = h.drawAt();
    expect(mid.x).toBeGreaterThan(10);
    expect(mid.x).toBeLessThan(30);
    expect(h.step(HAT_FALL, false)).toBe('pousou');
    expect(h.phase).toBe('chao');
    expect(h.step(0.01, false)).toBeNull();
  });

  it('não vai buscar antes do susto passar', () => {
    const h = new Hat();
    h.take(0, 0);
    h.drop(0, 0, 5, 5, true);
    expect(h.ready).toBe(false);
    expect(h.fetch()).toBe(false);
    h.step(HAT_SURPRISE, false);
    expect(h.ready).toBe(true);
  });

  it('busca, pega, fica feliz e volta para a cabeça', () => {
    const h = new Hat();
    h.take(0, 0);
    h.drop(0, 0, 5, 5, true);
    h.step(HAT_SURPRISE, false);
    expect(h.fetch()).toBe(true);
    expect(h.onFloor).toBe(true);
    h.arrive();
    expect(h.phase).toBe('pegando');
    expect(h.step(1, false)).toBe('colocou');
    expect(h.onHead).toBe(true);
    expect(h.step(1, false)).toBe('pronto');
    expect(h.phase).toBe('cabeca');
    expect(h.busy).toBe(false);
  });

  it('interrompido no meio da busca, volta a ficar no chão e pronto para ir de novo', () => {
    const h = new Hat();
    h.take(0, 0);
    h.drop(0, 0, 5, 5, true);
    h.step(HAT_SURPRISE, false);
    h.fetch();
    h.interrupt();
    expect(h.phase).toBe('chao');
    expect(h.ready).toBe(true);
  });

  it('caindo não se pega; do chão, sim', () => {
    const h = new Hat();
    h.take(0, 0);
    h.drop(0, 0, 5, 5, false);
    expect(h.take(5, 5)).toBe(false);
    h.step(HAT_FALL + 0.01, false);
    expect(h.take(5, 5)).toBe(true);
  });
});

describe('o claudinho busca o chapéu', () => {
  it('fica sem chapéu e surpreso, vai até ele, põe de volta e o chapéu salvo não muda', () => {
    const { world, a } = setup();
    expect(a.wearingHat).toBe(true);
    expect(a.tossHat(world, top(a))).toBe(true);
    expect(a.shownCostume).toBe('nenhuma');
    expect(a.costume).toBe('cartola');
    expect(a.wearingHat).toBe(false);
    run(world, HAT_FALL + 0.05);
    expect(a.hat.phase).toBe('chao');
    // poeirinha no pouso
    expect(world.dust.count).toBeGreaterThan(0);
    run(world, 10, () => a.hat.phase === 'cabeca');
    expect(a.hat.phase).toBe('cabeca');
    expect(Math.hypot(a.x - a.hat.x, a.y - a.hat.y)).toBeLessThan(6);
    expect(a.shownCostume).toBe('cartola');
    expect(a.info.costume).toBe('cartola');
  });

  it('trabalhando na mesa: levanta, busca e volta para a mesa', () => {
    const { world, a } = setup('gorro', 'TRABALHANDO');
    run(world, 15, () => a.seated);
    expect(a.seated).toBe(true);
    a.tossHat(world, top(a));
    run(world, 2, () => a.hat.phase === 'buscando');
    expect(a.hat.phase).toBe('buscando');
    expect(a.mode).toBe('livre');
    run(world, 10, () => a.hat.phase === 'cabeca');
    run(world, 15, () => a.seated);
    expect(a.mode).toBe('mesa');
    expect(a.seated).toBe(true);
  });

  it('pego no colo no meio da busca: depois de pousar, vai de novo', () => {
    const { world, a } = setup();
    a.tossHat(world, top(a));
    run(world, 2, () => a.hat.phase === 'buscando');
    a.pickUp(world);
    expect(a.hat.phase).toBe('chao');
    a.drop(world, a.x, a.y);
    run(world, 10, () => a.hat.phase === 'cabeca');
    expect(a.hat.phase).toBe('cabeca');
  });

  it('movimento reduzido: o chapéu já aparece no chão, sem poeira nem pulinho, e ele ainda busca', () => {
    const { world, a } = setup('boina', 'PARADO', true);
    a.tossHat(world, top(a));
    expect(a.hat.phase).toBe('chao');
    expect(world.dust.count).toBe(0);
    run(world, 10, () => a.hat.phase === 'cabeca');
    expect(a.hat.phase).toBe('cabeca');
    expect(a.hopT).toBe(-1);
  });

  it('sem chapéu (roupa ou nenhuma), não tira nada', () => {
    for (const c of ['nenhuma', 'gravata', 'maquininha']) {
      const { world, a } = setup(c);
      expect(a.tossHat(world, top(a))).toBe(false);
      expect(a.hat.phase).toBe('cabeca');
      expect(a.shownCostume).toBe(c);
    }
  });

  it('saindo da sala: o chapéu volta para a cabeça', () => {
    const { world, a } = setup();
    a.tossHat(world, top(a));
    a.mode = 'saindo';
    run(world, STEP);
    expect(a.hat.phase).toBe('cabeca');
  });
});

describe('enfeites do menu', () => {
  it('carinho acalma quem está bravo e deixa feliz, com coraçõezinhos', () => {
    const { world, a } = setup();
    a.temper = { drops: [], until: a.t * 1000 + TEMPER_MS };
    expect(a.angry).toBe(true);
    a.pet(world);
    expect(a.angry).toBe(false);
    expect(a.temper).toEqual(CALM_TEMPER);
    expect(a.happy).toBe(true);
    expect(world.particles.filter((p) => p.kind === 'coracao').length).toBeGreaterThan(0);
  });

  it('carinho no movimento reduzido: só a cara feliz, sem corações nem pulo', () => {
    const { world, a } = setup('cartola', 'PARADO', true);
    a.pet(world);
    expect(a.happy).toBe(true);
    expect(world.particles).toHaveLength(0);
    expect(a.hopT).toBe(-1);
  });

  it('chacoalhar acorda quem dorme e ele não volta a dormir logo', () => {
    const { world, a } = setup('cartola', 'PARADO');
    a.info = { ...a.info, lastActivity: Date.now() - 3 * 3600_000 };
    run(world, 10, () => a.idle?.kind === 'dormir');
    expect(a.idle?.kind).toBe('dormir');
    expect(a.sleepy).toBe(true);
    a.shake(world);
    expect(a.exclaiming).toBe(true);
    expect(a.idle).toBeNull();
    run(world, 20);
    expect(a.idle?.kind).not.toBe('dormir');
    expect(a.awakeUntil).toBeGreaterThanOrEqual(AWAKE_SECONDS);
  });

  it('café: vai até a cafeteira, toma e depois volta ao que a sessão pede', () => {
    const { world, a } = setup('cartola', 'TRABALHANDO');
    expect(layout.spots.some((s) => s.kind === 'cafe')).toBe(true);
    expect(a.sendTo(world, 'cafe')).toBe(true);
    expect(a.errand?.kind).toBe('cafe');
    // enquanto o recado dura, o estado da sessão (trabalhando) espera
    run(world, 20, () => a.errand === null);
    expect(a.errand).toBeNull();
    run(world, 15, () => a.seated);
    expect(a.mode).toBe('mesa');
  });

  it('sofá e mesa são temporários', () => {
    const { world, a } = setup('cartola', 'PARADO');
    expect(a.sendTo(world, 'sofa')).toBe(true);
    run(world, 15, () => !a.path.length);
    expect(a.onSofa).toBe(true);
    expect(a.errand!.seconds).toBeLessThanOrEqual(ERRAND_SECONDS.sofa);
    // chacoalhar levanta do sofá
    a.shake(world);
    expect(a.errand).toBeNull();
    expect(a.sendTo(world, 'mesa')).toBe(true);
    expect(a.atDesk).toBe(true);
    run(world, 40, () => a.errand === null);
    expect(a.errand).toBeNull();
    expect(a.mode).toBe('livre');
  });

  it('ocupado (no colo, atrás do chapéu) não aceita recado', () => {
    const { world, a } = setup();
    a.tossHat(world, top(a));
    expect(a.busy).toBe(true);
    expect(a.sendTo(world, 'cafe')).toBe(false);
  });
});

describe('opções do menu', () => {
  const base: EstadoDoClaudinho = {
    chapeu: true, bravo: false, dormindo: false, noSofa: false, naMesa: false, temMesa: true, temSofa: true,
    ocupado: false, podeRenomear: true, podeTirar: true,
  };
  const acoes = (e: Partial<EstadoDoClaudinho>) => opcoesDoClaudinho({ ...base, ...e }).map((o) => o.acao);

  it('com chapéu, tudo; tirar da sala por último e marcado', () => {
    const l = opcoesDoClaudinho(base);
    expect(l.map((o) => o.acao)).toEqual(['cracha', 'apelido', 'chapeu', 'carinho', 'cafe', 'acordar', 'sofa', 'mesa', 'tirar']);
    expect(l.at(-1)).toMatchObject({ perigo: true, separar: true });
    expect(l.find((o) => o.acao === 'chapeu')!.separar).toBe(true);
  });

  it('sem chapéu, sem "Tirar o chapéu" (e o separador passa para o carinho)', () => {
    const l = opcoesDoClaudinho({ ...base, chapeu: false });
    expect(l.some((o) => o.acao === 'chapeu')).toBe(false);
    expect(l.find((o) => o.acao === 'carinho')!.separar).toBe(true);
  });

  it('bravo: o carinho diz que acalma', () => {
    expect(opcoesDoClaudinho({ ...base, bravo: true }).find((o) => o.acao === 'carinho')!.rotulo).toMatch(/acalma/);
    expect(opcoesDoAgente(true)[0].rotulo).toMatch(/acalma/);
  });

  it('dormindo vira "Acordar"; acordado, "Chacoalhar"', () => {
    expect(opcoesDoClaudinho({ ...base, dormindo: true }).find((o) => o.acao === 'acordar')!.rotulo).toBe('Acordar');
    expect(opcoesDoClaudinho(base).find((o) => o.acao === 'acordar')!.rotulo).toBe('Chacoalhar');
  });

  it('no sofá não oferece o sofá; na mesa não oferece a mesa; sem sofá na sala, nada de sofá', () => {
    expect(acoes({ noSofa: true })).not.toContain('sofa');
    expect(acoes({ naMesa: true })).not.toContain('mesa');
    expect(acoes({ temSofa: false })).not.toContain('sofa');
    expect(acoes({ temMesa: false })).not.toContain('mesa');
  });

  it('ocupado: só o que não manda andar', () => {
    expect(acoes({ ocupado: true })).toEqual(['cracha', 'apelido', 'carinho', 'acordar', 'tirar']);
  });

  it('na demonstração (sem apelido nem tirar), só o crachá e os enfeites', () => {
    expect(acoes({ podeRenomear: false, podeTirar: false })).toEqual(['cracha', 'chapeu', 'carinho', 'cafe', 'acordar', 'sofa', 'mesa']);
  });

  it('agente secreto: carinho, chacoalhar e o dossiê', () => {
    expect(opcoesDoAgente(false).map((o) => o.acao)).toEqual(['carinho', 'acordar', 'dossie']);
  });

  it('setas dão a volta; Home e End vão às pontas', () => {
    expect(proximo(-1, 4, 'ArrowDown')).toBe(0);
    expect(proximo(3, 4, 'ArrowDown')).toBe(0);
    expect(proximo(0, 4, 'ArrowUp')).toBe(3);
    expect(proximo(2, 4, 'Home')).toBe(0);
    expect(proximo(1, 4, 'End')).toBe(3);
    expect(proximo(0, 0, 'ArrowDown')).toBe(-1);
  });

  it('o menu não sai da janela', () => {
    expect(posicionar(100, 100, 200, 300, 1280, 720)).toEqual({ x: 100, y: 100 });
    // perto da borda direita, abre para a esquerda do ponteiro
    expect(posicionar(1200, 100, 200, 300, 1280, 720).x).toBe(1000);
    // perto de baixo, sobe até caber
    expect(posicionar(100, 600, 200, 300, 1280, 720).y).toBe(720 - 300 - 8);
    // janela menor que o menu: encosta na margem
    expect(posicionar(10, 10, 400, 900, 320, 600)).toEqual({ x: 8, y: 8 });
  });
});

it('quem foi acalmado pelo carinho não fica bravo de novo sem novas solturas', () => {
  const { world, a } = setup();
  a.temper = { drops: [], until: 1e12 };
  a.pet(world);
  expect(isAngry(a.temper, a.t * 1000 + 1)).toBe(false);
});
