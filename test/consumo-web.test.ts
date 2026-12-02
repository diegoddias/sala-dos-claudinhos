// Consumo na sala: formatação pt-BR, a medida mais nova (limites são da conta), contexto, avisos de 80/95%,
// o painel e o telão na parede (sem cobrir nada, nas duas orientações).

import { describe, expect, it } from 'vitest';
import {
  compacto, contextoDe, faixasCruzadas, kTokens, nivelDe, numeroPtBR, pct, planoDaSala, quandoZera, textoContexto, textoPlano, zeraPorExtenso,
} from '../web/src/consumo.ts';
import { barraHtml, contextosHtml, planoHtml } from '../web/src/ui/consumo.ts';
import { computeLayout, propBoxes, TELAO_MIN_W, type Layout } from '../web/src/room.ts';
import type { Medida, SessionInfo } from '../shared/types.ts';

const sess = (id: string, medida?: Medida, consumo?: SessionInfo['consumo']): SessionInfo => ({
  id, projectSlug: 'p', title: id, titleSource: 'id', state: 'PARADO', stateReason: '', lastActivity: 0, subagents: [], archived: false,
  costume: 'nenhuma', filesTouched: [], ...(medida ? { medida } : {}), ...(consumo ? { consumo } : {}),
});
const medida = (em: number, cinco?: number, semana?: number, ctx = { used: 142_000, total: 200_000, pct: 71 }): Medida => ({
  rateLimits: [
    ...(cinco !== undefined ? [{ kind: 'five_hour', percentUsed: cinco, resetsAt: '2026-11-30T21:40:00Z' }] : []),
    ...(semana !== undefined ? [{ kind: 'seven_day', percentUsed: semana, resetsAt: '2026-12-07T12:00:00Z' }] : []),
  ],
  context: ctx,
  measuredAt: em,
});

describe('números em pt-BR', () => {
  it('inteiros com ponto de milhar', () => {
    expect(numeroPtBR(1234567)).toBe('1.234.567');
    expect(numeroPtBR(0)).toBe('0');
  });
  it('compacto: mil, mi, bi com vírgula decimal', () => {
    expect(compacto(950)).toBe('950');
    expect(compacto(12_300)).toBe('12,3 mil');
    expect(compacto(1_234_567)).toBe('1,2 mi');
    expect(compacto(123_456_789)).toBe('123 mi');
    expect(compacto(999_960)).toBe('1 mi');
    expect(compacto(3_400_000_000)).toBe('3,4 bi');
  });
  it('contexto em k, percentual com uma casa', () => {
    expect(kTokens(142_300)).toBe('142k');
    expect(kTokens(1_000_000)).toBe('1M');
    expect(kTokens(950)).toBe('950');
    expect(pct(63)).toBe('63%');
    expect(pct(7.54)).toBe('7,5%');
  });
});

describe('cores dos limites', () => {
  it('verde até 70, amarelo até 90, vermelho acima', () => {
    expect(nivelDe(69.9)).toBe('ok');
    expect(nivelDe(70)).toBe('atencao');
    expect(nivelDe(89.9)).toBe('atencao');
    expect(nivelDe(90)).toBe('critico');
  });
});

describe('quando zera (horário de São Paulo)', () => {
  const agora = Date.parse('2026-11-30T18:00:00Z'); // 15:00 de segunda em SP
  it('hoje só a hora; amanhã; outro dia com o dia da semana', () => {
    expect(quandoZera('2026-11-30T21:40:00Z', agora)).toBe('18:40');
    expect(zeraPorExtenso('2026-11-30T21:40:00Z', agora)).toBe('hoje às 18:40');
    expect(zeraPorExtenso('2026-12-01T12:00:00Z', agora)).toBe('amanhã às 09:00');
    expect(zeraPorExtenso('2026-12-07T12:00:00Z', agora)).toBe('seg, 07/12 às 09:00');
    expect(quandoZera('2026-12-07T12:00:00Z', agora, true)).toBe('SEG 9H');
    expect(quandoZera(undefined, agora)).toBeNull();
    expect(quandoZera('lixo', agora)).toBeNull();
  });
});

describe('a medida do plano', () => {
  it('vale a mais nova entre as sessões que têm janela', () => {
    const p = planoDaSala([sess('a', medida(100, 10, 20)), sess('b', medida(300, 63, 41)), sess('c', medida(500)), sess('d')]);
    expect(p?.sessionId).toBe('b');
    expect(p?.cinco?.percentUsed).toBe(63);
    expect(p?.semana?.percentUsed).toBe(41);
    expect(textoPlano(p)).toBe('Plano: 5h 63% · semana 41%');
  });
  it('sem medida: null e "sem medida ainda"', () => {
    expect(planoDaSala([sess('a'), sess('b', medida(1))])).toBeNull();
    expect(textoPlano(null)).toBe('Plano: sem medida ainda');
  });
});

describe('contexto', () => {
  it('do mod quando há; senão a estimativa do transcript', () => {
    const c = contextoDe(sess('a', medida(1)))!;
    expect(textoContexto(c)).toBe('contexto 142k / 200k · 71%');
    const e = contextoDe(sess('b', undefined, { hoje: 5, contexto: 142_000 }))!;
    expect(e.fonte).toBe('transcript');
    expect(textoContexto(e)).toBe('contexto ~142k');
    expect(contextoDe(sess('c', medida(1, undefined, undefined, { used: null as unknown as number, total: 200_000, pct: null as unknown as number })))).toBeNull();
  });
});

describe('aviso ao passar de 80% e 95%', () => {
  it('não avisa a primeira leitura; avisa cada faixa uma vez por ciclo', () => {
    const vistos = new Map<string, number>();
    const p = (v: number) => planoDaSala([sess('a', medida(1, v, 10))]);
    expect(faixasCruzadas(p(85), vistos)).toEqual([]); // já estava assim quando a sala abriu
    expect(faixasCruzadas(p(90), vistos)).toEqual([]);
    expect(faixasCruzadas(p(96), vistos)).toEqual([{ kind: 'five_hour', faixa: 95, pct: 96 }]);
    expect(faixasCruzadas(p(97), vistos)).toEqual([]);
    const v2 = new Map<string, number>();
    faixasCruzadas(p(50), v2);
    expect(faixasCruzadas(p(81), v2).map((x) => x.faixa)).toEqual([80]);
  });
});

describe('painel', () => {
  it('barra acessível, vazia sem medida', () => {
    expect(barraHtml(63, 'Janela')).toContain('aria-valuenow="63"');
    expect(barraHtml(null, 'Janela')).toContain('aria-valuetext="sem medida"');
  });
  it('limites com % exato e quando zeram; sem medida, o aviso', () => {
    const agora = Date.parse('2026-11-30T18:00:00Z');
    const h = planoHtml(planoDaSala([sess('a', medida(agora, 63, 41))]), agora);
    expect(h).toContain('63%');
    expect(h).toContain('zera hoje às 18:40');
    expect(h).toContain('zera seg, 07/12 às 09:00');
    expect(planoHtml(null, agora)).toContain('Sem medida ainda');
  });
  it('contexto de cada um, mais cheio primeiro, com subagentes (~N tokens sem a janela)', () => {
    const h = contextosHtml([
      { id: 'a', nome: 'Baixo', ctx: { usado: 10_000, total: 200_000, pct: 5, fonte: 'mod' }, agentes: [] },
      {
        id: 'b', nome: 'Cheio <b>', modelo: 'claude-opus-5-5', ctx: { usado: 180_000, total: 200_000, pct: 90, fonte: 'mod' },
        agentes: [{ agentId: 'x', descricao: 'Revisar', used: 51_000, measuredAt: 1 }],
      },
    ]);
    expect(h.indexOf('Cheio')).toBeLessThan(h.indexOf('Baixo'));
    expect(h).toContain('Cheio &lt;b&gt;');
    expect(h).toContain('~51.000 tokens');
  });
});

const telaoNaoCobre = (l: Layout) => {
  const boxes = propBoxes(l);
  const t = boxes.find((b) => b.name === 'telão')!;
  const ov = (a: typeof t, b: typeof t) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  return boxes.filter((b) => b !== t && b.name !== 'tapete' && b.name !== 'capacho' && ov(t, b)).map((b) => b.name);
};

describe('telão na parede', () => {
  it.each([
    [1280, 720, 6], [1366, 768, 12], [1920, 1080, 12], [1024, 768, 7], [2560, 1440, 30],
  ])('paisagem %ix%i (%i mesas): embaixo da placa, sem cobrir nada, dentro da parede', (w, h, n) => {
    const l = computeLayout(w, h, n);
    expect(l.telao).not.toBeNull();
    expect(telaoNaoCobre(l)).toEqual([]);
    const t = l.telao!;
    expect(t.y + t.h).toBeLessThanOrEqual(l.wallH - 13); // acima do lambri
    expect(t.w).toBeGreaterThanOrEqual(TELAO_MIN_W);
  });

  it.each([
    [1068, 1840, 12], [1080, 1920, 12], [1080, 1920, 30], [900, 1600, 12], [768, 1024, 12], [1125, 2436, 12],
  ])('retrato %ix%i (%i mesas): no vão livre da parede, sem cobrir nada', (w, h, n) => {
    const l = computeLayout(w, h, n);
    expect(l.orientation).toBe('retrato');
    expect(l.telao).not.toBeNull();
    expect(telaoNaoCobre(l)).toEqual([]);
    const t = l.telao!;
    expect(t.y + t.h).toBeLessThanOrEqual(l.wallH - 13);
    expect(t.x + t.w).toBeLessThanOrEqual(l.W);
  });

  it('sem lugar (celular estreito): sem telão, e o resto da parede igual', () => {
    const l = computeLayout(375, 812, 6);
    expect(l.telao).toBeNull();
  });
});
