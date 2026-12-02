// Brincadeiras da sala (só as partes puras): o gato, a bolinha de papel, a plantinha, o mural na parede e a
// montagem do "entregar para", e o nome da foto.

import { describe, expect, it } from 'vitest';
import { computeLayout, pilhinhaDe, propBoxes, type Layout } from '../web/src/room.ts';
import { Gato, PESOS, RONRONA_S, escolherAtividade, lugarNoSofa, noGato, poleiroDaJanela, type ArredoresDoGato, type OpcoesDoGato } from '../web/src/gato.ts';
import {
  BOLADA_MIN, PARADA_S, assentar, chaoDoLayout, chute, colisaoComClaudinhos, lixeiraDe, naLixeira, noChao, passoDaBola, velocidade, velocidadeDoArremesso,
  type ChaoDaBola, type EstadoBola,
} from '../web/src/bola.ts';
import { commitsDeHoje, estagioDaPlanta, murcha, ultimoTrabalho, MURCHA_MS } from '../web/src/planta.ts';
import { bilheteEm, envioDoBilhete, lugarDoMural, posicoesDosBilhetes, type BilheteSala } from '../web/src/mural.ts';
import { contadorDoBilhete } from '../web/src/ui/mural.ts';
import { legendaDaFoto, medidasDaMoldura, nomeDaFoto } from '../web/src/foto.ts';

const layout = computeLayout(1280, 720, 6);

/** Sorteio que devolve a lista na ordem e depois repete o último. */
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[Math.min(i++, v.length - 1)];
};

const opcoes = (o: Partial<OpcoesDoGato> = {}): OpcoesDoGato => ({
  mesasDeFolga: [], mesasComPapel: [], sofa: null, janela: false, pontoLivre: () => ({ x: 200, y: 200 }), ...o,
});

function arredores(o: Partial<ArredoresDoGato> = {}): ArredoresDoGato & { derrubados: number[] } {
  const derrubados: number[] = [];
  return {
    layout, calm: false, rand: () => 0.5, opcoes: () => opcoes(), mesaLivre: () => true, derrubou: (i) => derrubados.push(i), derrubados, ...o,
  };
}

const rodar = (g: Gato, e: ArredoresDoGato, s: number, dt = 1 / 30) => {
  const evs: string[] = [];
  for (let t = 0; t < s; t += dt) {
    const ev = g.step(dt, e);
    if (ev) evs.push(ev);
  }
  return evs;
};

/** Roda até a condição valer (no máximo `max` s). */
const ate = (g: Gato, e: ArredoresDoGato, cond: () => boolean, max = 60) => {
  for (let t = 0; t < max && !cond(); t += 1 / 30) g.step(1 / 30, e);
  expect(cond()).toBe(true);
};

describe('gato: o que ele resolve fazer', () => {
  it('só sorteia o que dá para fazer agora', () => {
    // só passear e sentar: r = 0 → passear; perto do fim → sentar
    expect(escolherAtividade(opcoes(), () => 0).tipo).toBe('passear');
    expect(escolherAtividade(opcoes(), () => 0.99).tipo).toBe('sentar');
    // com tudo, o último sorteado é a janela
    const tudo = opcoes({ mesasDeFolga: [2], mesasComPapel: [2], sofa: { x: 10, y: 10 }, janela: true });
    expect(escolherAtividade(tudo, () => 0.999).tipo).toBe('janela');
    const total = Object.values(PESOS).reduce((a, b) => a + b, 0);
    // logo depois de passear e sentar vem a mesa de quem está de folga
    const mesa = escolherAtividade(tudo, seq((PESOS.passear + PESOS.sentar + 1) / total, 0));
    expect(mesa).toEqual({ tipo: 'mesa', mesa: 2 });
  });

  it('vai até a mesa de quem está de folga, pula em cima e desce quando o dono senta', () => {
    const g = new Gato({ x: 200, y: 200 });
    let livre = true;
    const e = arredores({ mesaLivre: () => livre });
    g.comecar({ tipo: 'mesa', mesa: 0 }, e);
    expect(g.fase).toBe('indo');
    ate(g, e, () => !!g.poleiro && !g.pulo);
    rodar(g, e, 2);
    expect(g.poleiro).not.toBeNull();
    expect(g.mesa).toBe(0);
    expect(['deitado', 'dorme']).toContain(g.pose);
    expect(g.poleiro!.fundo).toBeGreaterThan(layout.desks[0].baseline);
    livre = false;
    rodar(g, e, 1);
    expect(g.poleiro).toBeNull();
    expect(g.mesa).toBeNull();
  });

  it('na mesa com papel, derruba uma folha da pilhinha (uma vez por visita)', () => {
    const g = new Gato({ x: 200, y: 200 });
    const e = arredores();
    g.comecar({ tipo: 'derrubar', mesa: 1 }, e);
    rodar(g, e, 40);
    expect(e.derrubados).toEqual([1]);
  });

  it('dorme no sofá e senta na janela', () => {
    const sofa = lugarNoSofa(layout)!;
    const g = new Gato({ x: 200, y: 200 });
    const e = arredores();
    g.comecar({ tipo: 'sofa', alvo: sofa }, e);
    ate(g, e, () => !!g.poleiro && !g.pulo);
    rodar(g, e, 0.1);
    expect(g.pose).toBe('dorme');
    expect(g.poleiro?.x).toBe(sofa.x);
    const j = new Gato({ x: 300, y: 200 });
    j.comecar({ tipo: 'janela' }, e);
    ate(j, e, () => !!j.poleiro && !j.pulo);
    expect(j.poleiro).toEqual(poleiroDaJanela(layout));
    rodar(j, e, 0.1);
    expect(j.pose).toBe('sentado');
  });

  it('clique ronrona por um tempo e acalma o pelo; com movimento reduzido, sem corações', () => {
    const g = new Gato({ x: 200, y: 200 });
    expect(g.ronronar(false).coracoes).toBe(true);
    expect(g.ronronando).toBe(true);
    rodar(g, arredores(), RONRONA_S + 0.1);
    expect(g.ronronando).toBe(false);
    expect(g.ronronar(true).coracoes).toBe(false);
  });

  it('no colo e solto: cai no chão livre e pousa; arrastado 4 vezes, fica de pelo arrepiado', () => {
    const g = new Gato({ x: 200, y: 200 });
    const e = arredores();
    for (let i = 0; i < 4; i++) {
      g.pegar(false);
      rodar(g, e, 0.2);
      expect(g.noColo).toBe(true);
      g.segurarEm(layout, 210, 210);
      expect(g.soltar(layout, g.x, g.y, false)).toBe(false);
      expect(rodar(g, e, 0.5)).toEqual(['pousou']);
    }
    expect(g.bravo).toBe(true);
    expect(g.pose).toBe('arrepiado');
    // carinho acalma
    g.ronronar(false);
    expect(g.bravo).toBe(false);
  });

  it('solto em cima de uma mesa vai para o chão livre mais perto', () => {
    const g = new Gato({ x: 200, y: 200 });
    const d = layout.desks[0];
    g.pegar(false);
    g.soltar(layout, d.cx, d.top + 25, false);
    expect(layout.grid.free(Math.floor(g.x / 4), Math.floor(g.y / 4))).toBe(true);
  });

  it('movimento reduzido: fica parado (dormindo no sofá) e não sai passeando', () => {
    const g = new Gato({ x: 200, y: 200 });
    g.aquietar(layout);
    const antes = { ...g.desenhoEm };
    rodar(g, arredores({ calm: true }), 30);
    expect(g.fase).toBe('parado');
    expect(g.desenhoEm).toEqual(antes);
    expect(g.pose).toBe('dorme');
    // solto no colo: só é posto no chão
    g.pegar(true);
    expect(g.soltar(layout, 300, 300, true)).toBe(true);
    expect(g.fase).toBe('parado');
  });

  it('a caixa de clique acompanha onde ele está desenhado', () => {
    const g = new Gato({ x: 200, y: 200 });
    expect(noGato(g, 200, 195)).toBe(true);
    expect(noGato(g, 230, 195)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

const salaVazia: ChaoDaBola = { W: 300, H: 200, wallH: 50, livre: () => true };
const bola = (o: Partial<EstadoBola> = {}): EstadoBola => ({ x: 150, y: 120, z: 0, vx: 0, vy: 0, vz: 0, parada: 0, ...o });
const correr = (b: EstadoBola, s: number, chao = salaVazia, calm = false) => {
  const evs: string[] = [];
  for (let t = 0; t < s; t += 1 / 60) evs.push(...passoDaBola(b, 1 / 60, chao, calm));
  return evs;
};

describe('bolinha de papel', () => {
  it('cai, quica cada vez mais baixo e assenta no chão', () => {
    const b = bola({ z: 30 });
    const evs = correr(b, 3);
    expect(evs.filter((e) => e === 'quicou').length).toBeGreaterThanOrEqual(2);
    expect(noChao(b)).toBe(true);
  });

  it('bate na parede e volta, perdendo força; não sai da sala', () => {
    const b = bola({ x: 290, vx: 200 });
    const evs = correr(b, 0.2);
    expect(evs).toContain('bateu');
    expect(b.vx).toBeLessThan(0);
    expect(b.x).toBeLessThanOrEqual(297);
    const c = bola({ y: 60, vy: -200 });
    correr(c, 0.3);
    expect(c.y).toBeGreaterThanOrEqual(53);
  });

  it('baixinha bate em móvel (chão bloqueado); no alto passa por cima', () => {
    const chao: ChaoDaBola = { ...salaVazia, livre: (x) => x < 200 };
    const b = bola({ x: 190, vx: 150 });
    correr(b, 0.2, chao);
    expect(b.x).toBeLessThan(200);
  });

  it('o atrito para a bolinha e o tempo parada conta', () => {
    const b = bola({ vx: 80 });
    correr(b, 4);
    expect(velocidade(b)).toBe(0);
    expect(b.parada).toBeGreaterThan(1);
    expect(PARADA_S).toBeGreaterThan(5);
  });

  it('movimento reduzido: não quica, vai direto ao chão e para', () => {
    const b = bola({ z: 30, vx: 100, vz: 50 });
    const evs = passoDaBola(b, 1 / 60, salaVazia, true);
    expect(evs).toEqual(['parou']);
    expect(b.z).toBe(0);
    expect(velocidade(b)).toBe(0);
    expect(correr(b, 1, salaVazia, true)).not.toContain('quicou');
  });

  it('acerta o claudinho na frente quando vem rápida e baixa, e volta', () => {
    const b = bola({ x: 100, y: 120, vx: 120 });
    expect(colisaoComClaudinhos(b, [{ x: 105, y: 120 }])).toBe(0);
    expect(b.vx).toBeLessThan(0);
    // devagar não é bolada
    expect(colisaoComClaudinhos(bola({ x: 100, vx: BOLADA_MIN - 1 }), [{ x: 104, y: 120 }])).toBe(-1);
    // alto demais passa por cima
    expect(colisaoComClaudinhos(bola({ x: 100, z: 40, vx: 120 }), [{ x: 104, y: 120 }])).toBe(-1);
    // indo para longe não acerta quem ficou para trás
    expect(colisaoComClaudinhos(bola({ x: 100, vx: 120 }), [{ x: 96, y: 120 }])).toBe(-1);
  });

  it('o chute manda para o meio da sala, no ar', () => {
    const b = bola({ x: 20, y: 120 });
    chute(b, { x: 15, y: 120 }, { x: 150, y: 120 }, () => 0.5);
    expect(b.vx).toBeGreaterThan(0);
    expect(b.vz).toBeGreaterThan(0);
  });

  it('o arremesso usa as últimas posições do ponteiro, com teto', () => {
    expect(velocidadeDoArremesso([{ x: 0, y: 0, t: 0 }])).toEqual({ vx: 0, vy: 0 });
    const v = velocidadeDoArremesso([{ x: 0, y: 0, t: 0 }, { x: 5, y: 0, t: 50 }]);
    expect(v.vx).toBeCloseTo(100);
    const forte = velocidadeDoArremesso([{ x: 0, y: 0, t: 0 }, { x: 100, y: 0, t: 10 }]);
    expect(Math.hypot(forte.vx, forte.vy)).toBeLessThanOrEqual(260.001);
  });

  it('na sala de verdade: a lixeira fica à esquerda da porta, no chão, e a bolinha nasce em chão livre', () => {
    const c = lixeiraDe(layout);
    expect(c.x + c.w).toBeLessThan(layout.door.x - 10);
    expect(naLixeira(layout, c.x + 3, c.y + 4)).toBe(true);
    const b = bola({ x: c.boca.x, y: c.boca.y });
    const chao = chaoDoLayout(layout);
    assentar(b, chao);
    expect(chao.livre(b.x, b.y)).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe('plantinha', () => {
  it('4 estágios pelos commits do dia', () => {
    expect([0, 1, 2, 3, 5, 6, 40].map(estagioDaPlanta)).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });

  it('commits e último trabalho só do dia de hoje (virou o dia, broto)', () => {
    const r = { dia: '2026-12-01', sessoes: [{ commits: 2, ultimoEm: 10 }, { ultimoEm: 30 }, { commits: 3 }] };
    expect(commitsDeHoje(r, '2026-12-01')).toBe(5);
    expect(commitsDeHoje(r, '2026-12-02')).toBe(0);
    expect(commitsDeHoje(null, '2026-12-01')).toBe(0);
    expect(ultimoTrabalho(r, '2026-12-01')).toBe(30);
    expect(ultimoTrabalho(r, '2026-12-02')).toBe(0);
  });

  it('murcha de dia sem ninguém trabalhando há 2 h; à noite ou com alguém trabalhando, não', () => {
    const agora = 10 * 3600_000;
    expect(murcha(14, agora, agora - MURCHA_MS - 1, false)).toBe(true);
    expect(murcha(14, agora, agora - MURCHA_MS + 1, false)).toBe(false);
    expect(murcha(14, agora, agora - MURCHA_MS - 1, true)).toBe(false);
    expect(murcha(22, agora, 1, false)).toBe(false);
    expect(murcha(7, agora, 0, false)).toBe(false);
    // sem trabalho nenhum hoje: só depois das 10h
    expect(murcha(9, agora, 0, false)).toBe(false);
    expect(murcha(10, agora, 0, false)).toBe(true);
  });
});

// ---------------------------------------------------------------------------

const bilhete = (o: Partial<BilheteSala> = {}): BilheteSala => ({ id: 'b1', texto: 'olá', cor: 0, criadoEm: 1, ...o });

describe('mural na parede', () => {
  const sobrepoe = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it.each([[1280, 720, 6], [1920, 1080, 12], [2560, 1440, 8], [3840, 1080, 6], [1068, 1840, 12]])('%ix%i: o quadro cabe na parede sem cobrir nada', (w, h, n) => {
    const l: Layout = computeLayout(w, h, n);
    const m = lugarDoMural(l)!;
    expect(m).not.toBeNull();
    if (m.noQuadroBranco) return expect(m.x).toBe(l.board!.x + 2);
    expect(m.y + m.h).toBeLessThanOrEqual(l.wallH - 13);
    // na porta: dentro da folha da porta; no vão: sem encostar em nada
    for (const b of propBoxes(l)) {
      if (m.naPorta && b.name === 'porta') expect(m.x >= b.x && m.x + m.w <= b.x + b.w).toBe(true);
      else expect(sobrepoe(m, b), b.name).toBe(false);
    }
  });

  it('sem vão: no quadro branco; sem quadro branco, na porta; parede larga: quadro de cortiça no vão', () => {
    expect(lugarDoMural(computeLayout(1920, 1080, 12))!.noQuadroBranco).toBe(true);
    expect(lugarDoMural(computeLayout(1280, 720, 6))!.naPorta).toBe(true);
    const largo = lugarDoMural(computeLayout(3840, 1080, 6))!;
    expect(largo.noQuadroBranco || largo.naPorta).toBeFalsy();
  });

  it('bilhetes em casas que não se cobrem; com bilhetes demais, os mais velhos somem por baixo', () => {
    const m = { x: 0, y: 0, w: 34, h: 24 };
    const p = posicoesDosBilhetes(m, 3);
    expect(sobrepoe(p[0], p[1])).toBe(false);
    const muitos = posicoesDosBilhetes(m, 40);
    expect(muitos[0].w).toBe(0);
    expect(muitos[39].w).toBeGreaterThan(0);
    const lista = [bilhete({ id: 'a' }), bilhete({ id: 'b' })];
    const pb = posicoesDosBilhetes(m, 2)[1];
    expect(bilheteEm(m, lista, pb.x + 1, pb.y + 1)?.id).toBe('b');
    expect(bilheteEm(m, lista, 33, 23)).toBeNull();
  });

  it('entregar para: as regras do crachá (só conversa da sala, uma vez só)', () => {
    const sala = [{ id: 'aaaa' }, { id: 'bbbb' }];
    expect(envioDoBilhete(bilhete(), 'aaaa', sala)).toEqual({ ok: true, sessionId: 'aaaa', texto: 'olá' });
    expect(envioDoBilhete(bilhete(), 'cccc', sala)).toEqual({ ok: false, erro: 'essa conversa não está na sala' });
    expect(envioDoBilhete(undefined, 'aaaa', sala).ok).toBe(false);
    const entregue = bilhete({ entregue: { sessionId: 'aaaa', nome: 'Pinpad', replyId: 'r', em: 1 } });
    expect(envioDoBilhete(entregue, 'bbbb', sala)).toEqual({ ok: false, erro: 'já foi entregue para Pinpad' });
    expect(envioDoBilhete(bilhete({ texto: 'x'.repeat(281) }), 'aaaa', sala).ok).toBe(false);
    expect(contadorDoBilhete('olá')).toBe('3/280');
  });
});

describe('foto da equipe', () => {
  it('nome do arquivo e legenda com a data e a hora locais', () => {
    const d = new Date(2026, 11, 1, 9, 5);
    expect(nomeDaFoto(d)).toBe('sala-dos-claudinhos-2026-12-01-09h05.png');
    expect(legendaDaFoto(d)).toBe('SALA DOS CLAUDINHOS - 01/12/2026 09:05');
  });

  it('a moldura de polaroid tem a faixa de baixo maior que as bordas', () => {
    const m = medidasDaMoldura(1280, 720);
    expect(m.baixo).toBeGreaterThan(m.borda);
    expect(m.W).toBe(1280 + 2 * m.borda);
    expect(m.H).toBe(720 + m.borda + m.baixo);
  });
});

describe('pilhinha da mesa', () => {
  it('fica em cima do tampo, à direita do notebook', () => {
    const d = layout.desks[0];
    const p = pilhinhaDe(d);
    expect(p.x).toBeGreaterThan(d.cx + 5);
    expect(p.y).toBeLessThan(d.top + 28);
  });
});
