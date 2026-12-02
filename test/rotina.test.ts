// A sala reagindo ao trabalho: céu pela hora, bagunça da mesa, cansaço do contexto e /compact, fim do
// expediente, aceno na porta e pijama.

import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../shared/types.ts';
import { computeLayout, type Layout } from '../web/src/room.ts';
import { Avatar, World } from '../web/src/actors.ts';
import {
  ACENO_MS, EXPEDIENTE_FOLGA_MS, arquivosDeHoje, dayPhase, deFolga, dePijama, deveAcenar, faseDaHora,
  fimDoExpediente, inicioDaDuvida, isNight, nivelDaBagunca, quemFala, temEstrelas,
} from '../web/src/rotina.ts';

const AGORA = 1_800_000_000_000;

function s(id: string, state: SessionInfo['state'], lastActivity = AGORA - 10 * 60_000, kind?: string): SessionInfo {
  return { id, state, lastActivity, title: id, costume: 'nenhuma', subagents: [], ...(kind ? { activity: { kind, label: kind } } : {}) } as unknown as SessionInfo;
}

describe('céu da janela pela hora local', () => {
  it('manhã clara, tarde, pôr do sol das 17h30 às 18h30, noite e madrugada', () => {
    expect(faseDaHora(0)).toBe('madrugada');
    expect(faseDaHora(5.4)).toBe('madrugada');
    expect(faseDaHora(5.5)).toBe('manha');
    expect(faseDaHora(9)).toBe('manha');
    expect(faseDaHora(12)).toBe('tarde');
    expect(faseDaHora(17.49)).toBe('tarde');
    expect(faseDaHora(17.5)).toBe('pordosol');
    expect(faseDaHora(18.49)).toBe('pordosol');
    expect(faseDaHora(18.5)).toBe('noite');
    expect(faseDaHora(23.9)).toBe('noite');
    expect(faseDaHora(24)).toBe('madrugada');
  });

  it('usa a hora e os minutos do Date (hora local)', () => {
    expect(dayPhase(new Date(2026, 11, 1, 17, 45))).toBe('pordosol');
    expect(dayPhase(new Date(2026, 11, 1, 18, 30))).toBe('noite');
    expect(dayPhase(new Date(2026, 11, 1, 7, 0))).toBe('manha');
  });

  it('estrelas e abajures só no escuro', () => {
    expect(isNight('noite')).toBe(true);
    expect(isNight('madrugada')).toBe(true);
    for (const f of ['manha', 'tarde', 'pordosol'] as const) {
      expect(isNight(f)).toBe(false);
      expect(temEstrelas(f)).toBe(false);
    }
    expect(temEstrelas('noite')).toBe(true);
  });
});

describe('pilhinha de papel na mesa', () => {
  it('aparece com 1 arquivo e cresce uma vez só, com 10; nunca passa disso', () => {
    expect([0, 1, 2, 9, 10, 25, 300, Number.NaN, -1].map(nivelDaBagunca)).toEqual([0, 1, 1, 1, 2, 2, 2, 0, 0]);
  });

  it('arquivos de hoje; números de outro dia ou sem números valem zero (mesa limpa)', () => {
    const r = { dia: '2026-12-01', sessoes: [{ sessionId: 'a', arquivos: 17 }] };
    expect(arquivosDeHoje(r, 'a', '2026-12-01')).toBe(17);
    expect(arquivosDeHoje(r, 'b', '2026-12-01')).toBe(0);
    expect(arquivosDeHoje(r, 'a', '2026-12-02')).toBe(0);
    expect(arquivosDeHoje(null, 'a', '2026-12-01')).toBe(0);
  });
});

describe('fim do expediente', () => {
  const folga = (id: string, ha = 3 * 60_000) => s(id, 'PARADO', AGORA - ha);

  it('todos de folga há mais de 2 min depois das 17h', () => {
    expect(fimDoExpediente([folga('a'), folga('b')], AGORA, 17)).toBe(true);
    expect(fimDoExpediente([folga('a'), folga('b')], AGORA, 22)).toBe(true);
  });

  it('antes das 17h, não', () => {
    expect(fimDoExpediente([folga('a'), folga('b')], AGORA, 16)).toBe(false);
  });

  it('um sozinho não conversa', () => {
    expect(fimDoExpediente([folga('a')], AGORA, 18)).toBe(false);
    expect(fimDoExpediente([], AGORA, 18)).toBe(false);
  });

  it('alguém trabalhando, com dúvida ou esperando tarefa em segundo plano: acaba', () => {
    expect(fimDoExpediente([folga('a'), s('b', 'TRABALHANDO', AGORA)], AGORA, 18)).toBe(false);
    expect(fimDoExpediente([folga('a'), s('b', 'DUVIDA')], AGORA, 18)).toBe(false);
    expect(fimDoExpediente([folga('a'), s('b', 'PARADO', AGORA - 9 * 60_000, 'esperando')], AGORA, 18)).toBe(false);
  });

  it('folga recente (2 min ou menos) ainda não conta', () => {
    expect(fimDoExpediente([folga('a'), folga('b', EXPEDIENTE_FOLGA_MS)], AGORA, 18)).toBe(false);
    expect(fimDoExpediente([folga('a'), folga('b', EXPEDIENTE_FOLGA_MS + 1)], AGORA, 18)).toBe(true);
  });

  it('a vez de falar passa de um em um, a cada 1,6 s', () => {
    expect([0, 1.7, 3.3, 4.9].map((t) => quemFala(t, 3))).toEqual([0, 1, 2, 0]);
    expect(quemFala(5, 0)).toBe(-1);
  });
});

describe('pijama da madrugada', () => {
  it('de 0h a 5h, só quem está de folga', () => {
    expect(dePijama(0, s('a', 'PARADO'))).toBe(true);
    expect(dePijama(4, s('a', 'PARADO'))).toBe(true);
    expect(dePijama(5, s('a', 'PARADO'))).toBe(false);
    expect(dePijama(23, s('a', 'PARADO'))).toBe(false);
    expect(dePijama(2, s('a', 'TRABALHANDO'))).toBe(false);
    expect(dePijama(2, s('a', 'DUVIDA'))).toBe(false);
    expect(dePijama(2, s('a', 'PARADO', AGORA, 'esperando'))).toBe(false);
  });

  it('esperando segundo plano não é folga', () => {
    expect(deFolga(s('a', 'PARADO', AGORA, 'esperando'))).toBe(false);
    expect(deFolga(s('a', 'PARADO'))).toBe(true);
  });
});

describe('aceno na porta', () => {
  it('a dúvida que já estava aberta conta do último movimento; a nova, de agora', () => {
    const d = s('a', 'DUVIDA', AGORA - 8 * 60_000);
    expect(inicioDaDuvida(undefined, d, AGORA, true)).toBe(AGORA - 8 * 60_000);
    expect(inicioDaDuvida(undefined, d, AGORA, false)).toBe(AGORA);
    // enquanto dura, o começo não muda
    expect(inicioDaDuvida(AGORA - 60_000, d, AGORA, false)).toBe(AGORA - 60_000);
    // acabou a dúvida
    expect(inicioDaDuvida(AGORA - 60_000, s('a', 'TRABALHANDO', AGORA), AGORA, false)).toBeUndefined();
  });

  it('acena depois de 5 min de dúvida, até abrirem o crachá', () => {
    expect(deveAcenar(undefined, AGORA, false)).toBe(false);
    expect(deveAcenar(AGORA - ACENO_MS, AGORA, false)).toBe(false);
    expect(deveAcenar(AGORA - ACENO_MS - 1, AGORA, false)).toBe(true);
    expect(deveAcenar(AGORA - ACENO_MS - 1, AGORA, true)).toBe(false);
  });
});

describe('na sala', () => {
  const layout: Layout = computeLayout(1280, 720, 12, 72, { x: 400, y: 660, w: 480, h: 52 });
  const STEP = 1 / 60;
  const run = (world: World, seconds: number) => {
    for (let t = 0; t < seconds; t += STEP) for (const a of world.avatars.values()) a.step(STEP, world);
  };
  const make = (world: World, id: string, state: SessionInfo['state']) => {
    const a = new Avatar(s(id, state, Date.now() - 10 * 60_000), layout.grid.randomFree(() => 0.3 + world.avatars.size * 0.1, layout.wallH + 10));
    world.avatars.set(id, a);
    world.assignDesk(a);
    a.mode = 'livre';
    return a;
  };

  it('fim do expediente: cada um ganha um lugar diferente na roda e vai para lá', () => {
    const world = new World(layout);
    const ids = ['a', 'b', 'c', 'd', 'e'];
    for (const id of ids) make(world, id, 'PARADO');
    world.setRoda(ids);
    const lugares = [...world.roda!.values()];
    expect(new Set(lugares.map((l) => `${l.x},${l.y}`)).size).toBe(ids.length);
    expect(lugares.map((l) => l.ordem).sort()).toEqual([0, 1, 2, 3, 4]);
    run(world, 20);
    for (const id of ids) {
      const a = world.avatars.get(id)!;
      expect(a.mode).toBe('roda');
      const l = world.roda!.get(id)!;
      expect(Math.hypot(a.x - l.x, a.y - l.y)).toBeLessThan(6);
    }
    // a mesma turma não remonta a roda
    const antes = world.roda;
    world.setRoda([...ids].reverse());
    expect(world.roda).toBe(antes);
    // alguém volta a trabalhar: a roda acaba e ele vai para a mesa
    world.setRoda(null);
    world.avatars.get('a')!.info = s('a', 'TRABALHANDO', Date.now());
    run(world, 1);
    expect(world.avatars.get('a')!.mode).toBe('mesa');
    expect(world.avatars.get('b')!.mode).toBe('livre');
  });

  it('aceno: com dúvida e na lista da porta, vai até a porta e acena; saiu da lista, volta para a mesa', () => {
    const world = new World(layout);
    const a = make(world, 'a', 'DUVIDA');
    world.acenam.add('a');
    run(world, 30);
    expect(a.mode).toBe('porta');
    expect(Math.hypot(a.x - layout.door.x, a.y - layout.door.y)).toBeLessThan(20);
    expect(['wave0', 'wave1']).toContain(a.pose);
    world.acenam.delete('a');
    run(world, 0.1);
    expect(a.mode).toBe('duvida');
  });

  it('pijama troca a fantasia mostrada e o gorro de dormir não sai', () => {
    const world = new World(layout);
    const a = make(world, 'a', 'PARADO');
    a.costume = 'cartola';
    expect(a.wearingHat).toBe(true);
    a.pijama = true;
    expect(a.shownCostume).toBe('pijama');
    expect(a.wearingHat).toBe(false);
  });
});
