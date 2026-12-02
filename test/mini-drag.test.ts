// Pegar um agente secreto (subagente) no colo: quem o ponteiro pega, segurar x clicar, onde cai, a poeirinha
// menor e a volta correndo para o chefe.

import { describe, expect, it } from 'vitest';
import type { SessionInfo, SubagentInfo } from '../shared/types.ts';
import { computeLayout, type Layout } from '../web/src/room.ts';
import { Avatar, MiniAgent, World, orbitPoint } from '../web/src/actors.ts';
import {
  AVATAR_HALF, DustPool, HOLD_MS, MINI_BOX, MINI_DUST_MAX, MINI_DUST_MIN, MINI_FALL, MINI_FALL_TIME, MINI_LIFT_PX,
  MINI_PAD, PressGesture, clampDrop, dropTotal, fallTime, pickAt, type AvatarHit, type MiniHit,
} from '../web/src/drag.ts';

const BAR = { x: 400, y: 660, w: 480, h: 52 };
const layout: Layout = computeLayout(1280, 720, 12, 72, BAR);

function session(id: string): SessionInfo {
  return { id, costume: 'nenhuma', title: id, state: 'PARADO', subagents: [], lastActivity: Date.now() } as unknown as SessionInfo;
}
function sub(id: string): SubagentInfo {
  return { toolUseId: id, description: 'procurar' } as unknown as SubagentInfo;
}

/** chefe parado num ponto livre e um agente secreto em volta dele */
function setup(calm = false): { world: World; boss: Avatar; mini: MiniAgent } {
  const world = new World(layout);
  world.calm = calm;
  const at = layout.grid.randomFree(() => 0.4, layout.wallH + 10);
  const boss = new Avatar(session('chefe'), at);
  world.avatars.set(boss.id, boss);
  const mini = new MiniAgent(boss, sub('t1'), 0);
  world.minis.set(mini.key, mini);
  return { world, boss, mini };
}

const STEP = 1 / 60;
function run(world: World, seconds: number): void {
  for (let t = 0; t < seconds; t += STEP) {
    const list = [...world.minis.values()];
    list.forEach((m, i) => m.step(STEP, world, i, list.length));
    world.stepParticles(STEP);
  }
}

describe('quem o ponteiro pega', () => {
  const boss: AvatarHit = { id: 'chefe', x: 100, y: 100, top: 100 - 22 };
  const mini = (x: number, y: number, extra: Partial<MiniHit> = {}): MiniHit => ({ key: 'm', x, y, lift: 0, dying: false, ...extra });

  it('em cima do desenho do agente, mesmo na frente do chefe, pega o agente', () => {
    const m = mini(104, 103);
    expect(pickAt(104, 96, [m], [boss])).toEqual({ kind: 'mini', id: 'm' });
    // agente atrás do chefe (pés mais acima) também ganha se o ponteiro está nele
    const behind = mini(100, 95);
    expect(pickAt(100, 88, [behind], [boss])).toEqual({ kind: 'mini', id: 'm' });
  });

  it('o agente desenhado por cima da plaquinha do chefe ganha dela; a folga dele, não', () => {
    const label = { kind: 'avatar' as const, id: 'chefe' };
    const m = mini(120, 112);
    expect(pickAt(120, 106, [m], [boss], label)).toEqual({ kind: 'mini', id: 'm' });
    expect(pickAt(120 + MINI_BOX.half + 1, 106, [m], [boss], label)).toEqual(label);
  });

  it('a folga em volta do agente não rouba o chefe', () => {
    const m = mini(104, 103);
    // fora da caixa do agente, dentro da folga dele, mas em cima do chefe
    const x = 104 - MINI_BOX.half - 2;
    expect(Math.abs(x - boss.x)).toBeLessThanOrEqual(AVATAR_HALF);
    expect(pickAt(x, 96, [m], [boss])).toEqual({ kind: 'avatar', id: 'chefe' });
    // o resto do corpo do chefe continua do chefe
    expect(pickAt(96, 84, [m], [boss])).toEqual({ kind: 'avatar', id: 'chefe' });
  });

  it('longe do chefe, a folga deixa pegar o agente errando por pouco', () => {
    const m = mini(200, 150);
    expect(pickAt(200 + MINI_BOX.half + MINI_PAD - 0.5, 145, [m], [boss])).toEqual({ kind: 'mini', id: 'm' });
    expect(pickAt(200, 150 + MINI_BOX.down + MINI_PAD - 0.5, [m], [boss])).toEqual({ kind: 'mini', id: 'm' });
    expect(pickAt(200 + MINI_BOX.half + MINI_PAD + 1, 145, [m], [boss])).toBeNull();
  });

  it('na folga de dois agentes, fica com o mais perto', () => {
    const a = mini(200, 150, { key: 'a' });
    const b = mini(216, 150, { key: 'b' });
    expect(pickAt(207, 144, [a, b], [])).toEqual({ kind: 'mini', id: 'a' });
    expect(pickAt(209, 144, [a, b], [])).toEqual({ kind: 'mini', id: 'b' });
  });

  it('agente sumindo não é pego; agente no colo é pego onde está desenhado', () => {
    expect(pickAt(200, 145, [mini(200, 150, { dying: true })], [])).toBeNull();
    const up = mini(200, 150, { lift: MINI_LIFT_PX });
    expect(pickAt(200, 150 - MINI_LIFT_PX - MINI_BOX.up + 1, [up], [])).toEqual({ kind: 'mini', id: 'm' });
  });
});

describe('segurar x clicar no agente', () => {
  it('clique rápido não levanta o agente (o clique abre a aba dele, como antes)', () => {
    const { world, mini } = setup();
    const g = new PressGesture(10, 10, 0);
    expect(g.poll(HOLD_MS - 50)).toBe(false);
    expect(g.release()).toBe('click');
    expect(mini.held).toBe(false);
    run(world, 0.2);
    expect(mini.held).toBe(false);
    expect(mini.dropping).toBe(false);
  });

  it('segurar levanta: sobe até o colo do agente, menor que o do claudinho, e fica parado no ar', () => {
    const { world, mini } = setup();
    const g = new PressGesture(10, 10, 0);
    expect(g.poll(HOLD_MS)).toBe(true);
    mini.pickUp(world);
    expect(mini.held).toBe(true);
    expect(mini.aflito).toBe(true);
    run(world, 0.3);
    expect(mini.lift).toBe(MINI_LIFT_PX);
    const before = { x: mini.x, y: mini.y };
    run(world, 0.5);
    // no colo não rodeia o chefe
    expect({ x: mini.x, y: mini.y }).toEqual(before);
    expect(g.release()).toBe('drop');
  });

  it('solto, cai devagar, achata, levanta 4 a 6 grãos de poeira e fica normal', () => {
    const { world, mini } = setup();
    let lands = 0;
    world.onLand = (a) => {
      if (a === mini) lands++;
    };
    mini.pickUp(world);
    run(world, 0.3);
    const p = layout.grid.randomFree(() => 0.8, layout.wallH + 10);
    mini.holdAt(world, p.x, p.y);
    mini.drop(world, p.x, p.y);
    expect(mini.held).toBe(false);
    expect(mini.dropping).toBe(true);
    expect(fallTime(MINI_LIFT_PX, MINI_FALL)).toBe(MINI_FALL_TIME);
    run(world, MINI_FALL_TIME + STEP);
    expect(lands).toBe(1);
    expect(mini.squash).toBe(1);
    expect(world.dust.count).toBeGreaterThanOrEqual(MINI_DUST_MIN);
    expect(world.dust.count).toBeLessThanOrEqual(MINI_DUST_MAX);
    run(world, dropTotal(MINI_LIFT_PX, MINI_FALL));
    expect(mini.dropping).toBe(false);
    expect(mini.squash).toBe(0);
  });

  it('movimento reduzido: só põe no chão, sem queda nem poeira', () => {
    const { world, mini } = setup(true);
    mini.pickUp(world);
    expect(mini.lift).toBe(MINI_LIFT_PX);
    const p = layout.grid.randomFree(() => 0.8, layout.wallH + 10);
    mini.drop(world, p.x, p.y);
    expect(mini.dropping).toBe(false);
    expect(mini.lift).toBe(0);
    expect(world.dust.count).toBe(0);
    expect(mini.homing).toBe(true);
  });
});

describe('onde o agente cai', () => {
  it('solto em cima da barra de controles ou de uma mesa, vai para o chão livre (o mesmo clampDrop)', () => {
    const { world, mini } = setup(true);
    const c = layout.controls!;
    mini.pickUp(world);
    mini.drop(world, c.x + c.w / 2, c.y + c.h / 2);
    expect({ x: mini.x, y: mini.y }).toEqual(clampDrop(layout, c.x + c.w / 2, c.y + c.h / 2));
    expect(mini.y).toBeLessThan(c.y);
    const d = layout.desks[0];
    mini.pickUp(world);
    mini.drop(world, d.cx, d.top + 26);
    expect({ x: mini.x, y: mini.y }).toEqual(clampDrop(layout, d.cx, d.top + 26));
  });

  it('no colo, não sai da sala nem sobe na parede', () => {
    const { world, mini } = setup();
    mini.pickUp(world);
    mini.holdAt(world, -50, -50);
    expect(mini.x).toBeGreaterThan(0);
    expect(mini.y).toBeGreaterThan(layout.wallH);
  });
});

describe('a volta para o chefe', () => {
  it('a roda acompanha o chefe', () => {
    const a = orbitPoint({ x: 100, y: 100 }, 0.7, 1, 3);
    const b = orbitPoint({ x: 300, y: 180 }, 0.7, 1, 3);
    expect(b.x - a.x).toBeCloseTo(200);
    expect(b.y - a.y).toBeCloseTo(80);
    expect(Math.hypot(a.x - 100, (a.y - 104) / 0.45)).toBeCloseTo(15);
  });

  it('depois de pousar, corre de volta para a roda e volta a rodear', () => {
    const { world, boss, mini } = setup();
    mini.pickUp(world);
    const far = clampDrop(layout, boss.x + 160, boss.y);
    mini.drop(world, far.x, far.y);
    run(world, dropTotal(MINI_LIFT_PX, MINI_FALL) + STEP);
    expect(mini.homing).toBe(true);
    run(world, 2);
    expect(mini.homing).toBe(false);
    const d = Math.hypot(mini.x - boss.x, mini.y - boss.y);
    expect(d).toBeLessThan(25);
  });

  it('se o chefe foi levado para outro canto enquanto isso, vai para o lugar novo', () => {
    const { world, boss, mini } = setup();
    mini.pickUp(world);
    mini.drop(world, mini.x, mini.y);
    // o chefe é pego e levado para longe enquanto o agente cai
    boss.pickUp(world);
    const there = clampDrop(layout, boss.x + 200, boss.y + 40);
    boss.holdAt(world, there.x, there.y);
    boss.drop(world, there.x, there.y);
    boss.dropT = -1;
    run(world, dropTotal(MINI_LIFT_PX, MINI_FALL) + 3);
    expect(Math.hypot(mini.x - boss.x, mini.y - boss.y)).toBeLessThan(25);
  });

  it('chefe no colo e agente no chão: o agente corre aflito em volta, não fica no colo', () => {
    const { world, boss, mini } = setup();
    boss.pickUp(world);
    run(world, 0.1);
    expect(mini.flustered).toBe(true);
    expect(mini.held).toBe(false);
  });

  it('o subagente acabou com o agente no colo: larga e some', () => {
    const { world, mini } = setup();
    mini.pickUp(world);
    mini.dying = true;
    run(world, 0.4);
    expect(mini.held).toBe(false);
    expect(mini.dead).toBe(true);
  });
});

describe('poeirinha do agente', () => {
  it('4 a 6 grãos, do mesmo vetor fixo', () => {
    const pool = new DustPool(40);
    const before = [...pool.items];
    let s = 3;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    pool.burst(0, 0, 1, rand, true);
    expect(pool.count).toBe(MINI_DUST_MIN);
    pool.clear();
    pool.burst(0, 0, 20, rand, true);
    expect(pool.count).toBe(MINI_DUST_MAX);
    pool.items.forEach((p, i) => expect(p).toBe(before[i]));
  });
});
