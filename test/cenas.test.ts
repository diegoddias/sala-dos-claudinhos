// Cenas raras com o gato (carinho, agente secreto incomodando) e o "juntar a folha" que o gato derrubou:
// o sorteio com aleatório injetável, o intervalo mínimo, a escolha de quem faz e as máquinas de estado, e
// as mesmas coisas de verdade numa sala montada (World + Brincadeiras).

import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../shared/types.ts';
import { computeLayout, type Layout } from '../web/src/room.ts';
import { Avatar, MiniAgent, World } from '../web/src/actors.ts';
import { Brincadeiras } from '../web/src/brincadeiras.ts';
import {
  ABAIXAR_S, AGENTE_MEDIA_S, CARINHO_MEDIA_S, CARINHO_S, CENA_CHECA_S, CENA_INDO_MAX_S, CENA_MIN_S, CUTUCA_S, JUNTAR_ATE_S, JUNTAR_DE_S, JUNTAR_MAX_S,
  PATADA_S, chanceNoPasso, escolherQuem, esperaDaFolha, novaCena, novoJuntar, passoDaCena, passoDoJuntar, sortearCena,
} from '../web/src/cenas.ts';

const sempre = () => 0;
const nunca = () => 0.999999;

describe('sorteio das cenas', () => {
  const ambas = { carinho: true, agente: true };

  it('frequências: carinho ~10 min, agente ~15 min, mínimo de 4 min entre cenas', () => {
    expect(CARINHO_MEDIA_S).toBe(600);
    expect(AGENTE_MEDIA_S).toBe(900);
    expect(CENA_MIN_S).toBeGreaterThanOrEqual(120);
  });

  it('chance por sorteio é a de um processo de Poisson com a média pedida', () => {
    expect(chanceNoPasso(600, 5)).toBeCloseTo(1 - Math.exp(-5 / 600));
    expect(chanceNoPasso(0)).toBe(0);
  });

  it('nunca duas cenas antes do intervalo mínimo', () => {
    expect(sortearCena(100, 100 - CENA_MIN_S + 1, ambas, sempre)).toBeNull();
    expect(sortearCena(100, 100 - CENA_MIN_S, ambas, sempre)).not.toBeNull();
  });

  it('o agente vem primeiro quando os dois saem no sorteio; sem mini agente, só carinho', () => {
    expect(sortearCena(1e4, 0, ambas, sempre)).toBe('agente');
    expect(sortearCena(1e4, 0, { carinho: true, agente: false }, sempre)).toBe('carinho');
    expect(sortearCena(1e4, 0, { carinho: false, agente: false }, sempre)).toBeNull();
  });

  it('o sorteio pode não sair', () => {
    expect(sortearCena(1e4, 0, ambas, nunca)).toBeNull();
    // logo abaixo da chance do carinho sai carinho; logo acima, nada
    const pc = chanceNoPasso(CARINHO_MEDIA_S);
    const seq = (...v: number[]) => {
      let i = 0;
      return () => v[i++];
    };
    expect(sortearCena(1e4, 0, ambas, seq(0.99, pc * 0.99))).toBe('carinho');
    expect(sortearCena(1e4, 0, ambas, seq(0.99, pc * 1.01))).toBeNull();
  });

  it('a média sai perto da pedida (simulação com aleatório determinístico)', () => {
    let s = 7;
    const r = () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
    let n = 0;
    const horas = 2000;
    for (let t = 0; t < horas * 3600; t += CENA_CHECA_S) if (sortearCena(1e9, 0, { carinho: true, agente: false }, r)) n++;
    const media = (horas * 3600) / n;
    expect(media).toBeGreaterThan(CARINHO_MEDIA_S * 0.9);
    expect(media).toBeLessThan(CARINHO_MEDIA_S * 1.1);
  });
});

describe('quem faz', () => {
  const cs = [
    { id: 'perto', x: 100, y: 100, livre: true },
    { id: 'meio', x: 150, y: 100, livre: true },
    { id: 'longe', x: 600, y: 100, livre: true },
    { id: 'trabalhando', x: 99, y: 100, livre: false },
  ];
  it('o de folga mais perto', () => {
    expect(escolherQuem(cs, { x: 100, y: 100 }, new Set())).toBe('perto');
  });
  it('um claudinho por tarefa: quem já está ocupado fica de fora', () => {
    expect(escolherQuem(cs, { x: 100, y: 100 }, new Set(['perto']))).toBe('meio');
  });
  it('raio: só quem está perto (carinho no gato)', () => {
    expect(escolherQuem(cs, { x: 600, y: 100 }, new Set(['longe']), 100)).toBeNull();
    expect(escolherQuem(cs, { x: 600, y: 100 }, new Set(), 100)).toBe('longe');
  });
  it('ninguém de folga: ninguém', () => {
    expect(escolherQuem([cs[3]], { x: 0, y: 0 }, new Set())).toBeNull();
  });
});

describe('máquina da cena', () => {
  it('carinho: indo → chegou → acabou', () => {
    const c = novaCena('carinho', 'a');
    expect(passoDaCena(c, 1, true, false)).toBe('segue');
    expect(passoDaCena(c, 0.1, true, true)).toBe('chegou');
    expect(passoDaCena(c, CARINHO_S / 2, true, true)).toBe('segue');
    expect(passoDaCena(c, CARINHO_S, true, true)).toBe('acabou');
  });
  it('agente: indo → cutucando → patada → acabou', () => {
    const c = novaCena('agente', 'm');
    expect(passoDaCena(c, 0.1, true, true)).toBe('chegou');
    expect(passoDaCena(c, CUTUCA_S - 0.5, true, true)).toBe('segue');
    expect(passoDaCena(c, 0.6, true, true)).toBe('patada');
    expect(c.fase).toBe('patada');
    expect(passoDaCena(c, PATADA_S, true, false)).toBe('acabou');
  });
  it('quem faz sumiu, foi trabalhar ou o gato foi pego: desiste', () => {
    expect(passoDaCena(novaCena('carinho', 'a'), 0.1, false, true)).toBe('desistiu');
  });
  it(`não chega em ${CENA_INDO_MAX_S} s: desiste`, () => {
    const c = novaCena('carinho', 'a');
    expect(passoDaCena(c, CENA_INDO_MAX_S + 0.1, true, false)).toBe('desistiu');
  });
});

describe('juntar a folha', () => {
  const folha = { x: 200, y: 200 };
  const mesa = { x: 300, y: 150 };
  it(`a folha espera entre ${JUNTAR_DE_S} e ${JUNTAR_ATE_S} s`, () => {
    expect(esperaDaFolha(() => 0)).toBe(JUNTAR_DE_S);
    expect(esperaDaFolha(() => 1)).toBe(JUNTAR_ATE_S);
  });
  it('indo → abaixou → pegou → levando → entregou', () => {
    const j = novoJuntar('a');
    expect(passoDoJuntar(j, 0.1, { x: 100, y: 200 }, folha, mesa)).toBe('segue');
    expect(passoDoJuntar(j, 0.1, { x: 198, y: 201 }, folha, mesa)).toBe('abaixou');
    expect(j.fase).toBe('abaixando');
    expect(passoDoJuntar(j, ABAIXAR_S / 2, { x: 198, y: 201 }, folha, mesa)).toBe('segue');
    expect(passoDoJuntar(j, ABAIXAR_S, { x: 198, y: 201 }, folha, mesa)).toBe('pegou');
    expect(j.fase).toBe('levando');
    expect(passoDoJuntar(j, 0.1, { x: 250, y: 180 }, folha, mesa)).toBe('segue');
    expect(passoDoJuntar(j, 0.1, { x: 305, y: 152 }, folha, mesa)).toBe('entregou');
  });
  it('quem junta foi trabalhar: desiste; preso demais: desiste', () => {
    expect(passoDoJuntar(novoJuntar('a'), 0.1, null, folha, mesa)).toBe('desistiu');
    expect(passoDoJuntar(novoJuntar('a'), JUNTAR_MAX_S + 1, { x: 0, y: 0 }, folha, mesa)).toBe('desistiu');
  });
});

// ---------------------------------------------------------------------------
// Na sala de verdade

const sala: Layout = computeLayout(1280, 720, 12, 72, { x: 400, y: 660, w: 480, h: 52 });
const sessao = (id: string, state: SessionInfo['state'] = 'PARADO', subagents: unknown[] = []) =>
  ({ id, costume: 'nenhuma', title: id, state, subagents, lastActivity: Date.now() - 10 * 60_000 }) as unknown as SessionInfo;
const STEP = 1 / 60;

function montar(calm = false, state: SessionInfo['state'] = 'PARADO') {
  const world = new World(sala);
  world.calm = calm;
  const a = new Avatar(sessao('um', state), sala.grid.randomFree(() => 0.5, sala.wallH + 30));
  world.avatars.set(a.id, a);
  world.assignDesk(a);
  a.mode = state === 'PARADO' ? 'livre' : 'mesa';
  return { world, a, b: new Brincadeiras(world) };
}
function rodar(world: World, b: Brincadeiras, s: number, ate: () => boolean = () => false): number {
  for (let t = 0; t < s; t += STEP) {
    for (const x of world.avatars.values()) x.step(STEP, world);
    const porChefe = new Map<string, MiniAgent[]>();
    for (const m of world.minis.values()) porChefe.set(m.parentId, [...(porChefe.get(m.parentId) ?? []), m]);
    for (const l of porChefe.values()) l.forEach((m, i) => m.step(STEP, world, i, l.length));
    b.step(STEP);
    world.stepParticles(STEP);
    if (ate()) return t;
  }
  return Infinity;
}

describe('na sala: carinho no gato', () => {
  it('forçado: o claudinho de folga vai até o gato, os dois ficam felizes, e acaba', () => {
    const { world, a, b } = montar();
    b.forcarCena = 'carinho';
    expect(rodar(world, b, 120, () => !!b.cena)).toBeLessThan(120);
    expect(b.cena?.quem).toBe('um');
    let felizes = false;
    let coracoes = false;
    rodar(world, b, 30, () => {
      if (a.happy && b.gato.ronronando) felizes = true;
      if (world.particles.some((p) => p.kind === 'coracao')) coracoes = true;
      return !b.cena;
    });
    expect(felizes).toBe(true);
    expect(coracoes).toBe(true);
    expect(b.cena).toBeNull();
  });

  it('quem trabalha não participa', () => {
    const { world, b } = montar(false, 'TRABALHANDO');
    b.forcarCena = 'carinho';
    rodar(world, b, 8);
    expect(b.cena).toBeNull();
  });

  it('movimento reduzido: só o estado final (feliz e ronronando), sem ir até o gato', () => {
    const { world, a, b } = montar(true);
    b.forcarCena = 'carinho';
    rodar(world, b, 10, () => b.gato.ronronando);
    expect(b.gato.ronronando).toBe(true);
    expect(a.happy).toBe(true);
    expect(b.cena).toBeNull();
    expect(world.particles.length).toBe(0);
  });

  it('com a bolinha na sala, nada de cena', () => {
    const { world, b } = montar();
    b.forcarCena = 'carinho';
    b.tirarDaLixeira();
    rodar(world, b, 4);
    expect(b.cena).toBeNull();
  });
});

describe('na sala: agente secreto incomodando o gato', () => {
  function comAgente(calm = false) {
    const s = montar(calm);
    const sub = { toolUseId: 't1', description: 'espião', type: 'general' };
    s.a.info = sessao('um', 'TRABALHANDO', [sub]);
    s.a.mode = 'mesa';
    const m = new MiniAgent(s.a, sub as never, 0);
    s.world.minis.set(m.key, m);
    return { ...s, m };
  }

  it('forçado: rodeia, o gato arrepia e dá a patada, o agente se assusta e volta para o chefe', () => {
    const { world, b, m } = comAgente();
    b.forcarCena = 'agente';
    expect(rodar(world, b, 120, () => !!b.cena)).toBeLessThan(120);
    let rodeou = false;
    let arrepiou = false;
    let susto = false;
    rodar(world, b, 30, () => {
      if (b.cena?.fase === 'agindo' && m.visita) rodeou = true;
      if (b.gato.bravo) arrepiou = true;
      if (m.exclaiming) susto = true;
      return !b.cena;
    });
    expect(rodeou).toBe(true);
    expect(arrepiou).toBe(true);
    expect(susto).toBe(true);
    expect(m.visita).toBeNull();
  });

  it('movimento reduzido: pelo arrepiado e susto na hora, sem o agente sair do lugar', () => {
    const { world, b, m } = comAgente(true);
    b.forcarCena = 'agente';
    rodar(world, b, 10, () => b.gato.bravo);
    expect(b.gato.bravo).toBe(true);
    expect(m.exclaiming).toBe(true);
    expect(m.visita).toBeNull();
  });
});

describe('na sala: juntar a folha derrubada', () => {
  it('depois do tempinho, o claudinho de folga leva a folha de volta para a mesa', () => {
    const { world, a, b } = montar();
    const d = sala.desks[a.desk!.index];
    b.folhaCaiu(d.index, { x: d.cx, y: d.top + 20 }, { x: d.cx + 6, y: d.top + 38 });
    expect(b.folhasCaidas(d.index)).toBe(1);
    // ninguém vem antes do tempo
    rodar(world, b, JUNTAR_DE_S - 1);
    expect(b.juntar).toBeNull();
    let levou = false;
    let abaixou = false;
    const t = rodar(world, b, JUNTAR_ATE_S + 40, () => {
      if (b.juntar?.fase === 'levando') levou = true;
      if (a.squash === 1 && b.juntar?.fase === 'abaixando') abaixou = true;
      return b.folhasCaidas(d.index) === 0;
    });
    expect(t).toBeLessThan(Infinity);
    expect(abaixou).toBe(true);
    expect(levou).toBe(true);
    expect(b.juntar).toBeNull();
  });

  it('ninguém de folga: a folha espera no chão', () => {
    const { world, a, b } = montar(false, 'TRABALHANDO');
    const d = sala.desks[a.desk!.index];
    b.folhaCaiu(d.index, { x: d.cx, y: d.top + 20 }, { x: d.cx + 6, y: d.top + 38 });
    rodar(world, b, JUNTAR_ATE_S + 5);
    expect(b.juntar).toBeNull();
    expect(b.folhasCaidas(d.index)).toBe(1);
  });

  it('movimento reduzido: depois do tempo a folha só volta para a mesa, sem ninguém ir buscar', () => {
    const { world, a, b } = montar(true);
    const d = sala.desks[a.desk!.index];
    b.folhaCaiu(d.index, { x: d.cx, y: d.top + 20 }, { x: d.cx + 6, y: d.top + 38 });
    let alguem = false;
    rodar(world, b, JUNTAR_ATE_S + 1, () => {
      if (b.juntar) alguem = true;
      return false;
    });
    expect(alguem).toBe(false);
    expect(b.folhasCaidas(d.index)).toBe(0);
  });
});
