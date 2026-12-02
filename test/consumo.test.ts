// Consumo de tokens: message.usage das linhas assistant, sem contar duas vezes a mesma chamada,
// com "hoje" no fuso de São Paulo, subagentes somados ao pai e leitura incremental do arquivo.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Consumo, LeitorDeUso, custoDe, diaLocal, registroDe, totalDe } from '../server/consumo.ts';
import { modeloBase, precoDe } from '../shared/precos.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sala-consumo-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

interface U {
  in?: number;
  out?: number;
  cw?: number;
  cr?: number;
  cw1h?: number;
}
/** Uma linha assistant como o app grava: um bloco por linha, o usage repetido. */
function asst(id: string, ts: string, u: U, model = 'claude-opus-5-5', block = 'text'): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: ts,
    requestId: `req_${id}`,
    uuid: `${id}-${block}-${Math.random()}`,
    message: {
      id,
      model,
      content: [{ type: block, text: 'x' }],
      usage: {
        input_tokens: u.in ?? 0,
        output_tokens: u.out ?? 0,
        cache_creation_input_tokens: u.cw ?? 0,
        cache_read_input_tokens: u.cr ?? 0,
        cache_creation: { ephemeral_1h_input_tokens: u.cw1h ?? 0, ephemeral_5m_input_tokens: (u.cw ?? 0) - (u.cw1h ?? 0) },
      },
    },
  });
}
const pessoa = (ts: string, text = 'faz isso') => JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: text } });
const ferramenta = (ts: string) =>
  JSON.stringify({ type: 'user', timestamp: ts, toolUseResult: {}, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } });
const escrever = (f: string, linhas: string[]) => writeFileSync(f, linhas.join('\n') + '\n');
const somar = (f: string, linhas: string[]) => appendFileSync(f, linhas.join('\n') + '\n');

describe('registro de uso', () => {
  it('lê os quatro números e o modelo; ignora mensagens sintéticas e linhas sem usage', () => {
    const r = registroDe(JSON.parse(asst('m1', '2026-11-30T15:00:00Z', { in: 3, out: 50, cw: 100, cr: 1000 })));
    expect(r).toMatchObject({ id: 'm1', modelo: 'claude-opus-5-5', entrada: 3, saida: 50, cacheEscrita: 100, cacheLeitura: 1000 });
    expect(registroDe(JSON.parse(asst('m2', '2026-11-30T15:00:00Z', { out: 5 }, '<synthetic>')))).toBeNull();
    expect(registroDe({ type: 'assistant', timestamp: '2026-11-30T15:00:00Z', message: { id: 'x', model: 'm' } })).toBeNull();
    expect(registroDe({ type: 'user', message: { usage: {} } })).toBeNull();
  });
});

describe('o mesmo message.id em várias linhas conta uma vez', () => {
  it('thinking + text + tool_use com o mesmo id e usage repetido', () => {
    const f = join(dir, 's.jsonl');
    const u = { in: 2, out: 300, cw: 500, cr: 10_000 };
    escrever(f, [
      pessoa('2026-11-30T15:00:00Z'),
      asst('msg_A', '2026-11-30T15:00:01Z', u, undefined, 'thinking'),
      asst('msg_A', '2026-11-30T15:00:02Z', u, undefined, 'text'),
      asst('msg_A', '2026-11-30T15:00:03Z', u, undefined, 'tool_use'),
      ferramenta('2026-11-30T15:00:04Z'),
      asst('msg_B', '2026-11-30T15:00:05Z', { in: 1, out: 20, cw: 0, cr: 10_800 }),
    ]);
    const l = new LeitorDeUso(f);
    l.atualizar();
    expect(l.registros.size).toBe(2);
    const t = [...l.registros.values()].reduce((a, r) => a + r.saida, 0);
    expect(t).toBe(320);
  });

  it('linhas do streaming com números parciais: fica o maior de cada um', () => {
    const f = join(dir, 's.jsonl');
    escrever(f, [asst('msg_A', '2026-11-30T15:00:01Z', { in: 2, out: 1 }), asst('msg_A', '2026-11-30T15:00:02Z', { in: 2, out: 420 })]);
    const l = new LeitorDeUso(f);
    l.atualizar();
    expect([...l.registros.values()][0].saida).toBe(420);
  });

  it('sem message.id cai no requestId', () => {
    const raw = JSON.parse(asst('m', '2026-11-30T15:00:00Z', { out: 1 }));
    delete raw.message.id;
    expect(registroDe(raw)?.id).toBe('req_m');
  });
});

describe('virada do dia em São Paulo', () => {
  it('02:59Z do dia 30 ainda é dia 29 em São Paulo (UTC−3); 03:00Z já é dia 30', () => {
    expect(diaLocal(Date.parse('2026-11-30T02:59:59Z'))).toBe('2026-11-29');
    expect(diaLocal(Date.parse('2026-11-30T03:00:00Z'))).toBe('2026-11-30');
  });

  it('"hoje" separa as chamadas pela meia-noite local, não pela UTC', () => {
    const f = join(dir, 'aaaaaaaa-1111-4111-8111-111111111111.jsonl');
    escrever(f, [
      asst('ontem', '2026-11-30T02:30:00Z', { out: 100 }), // 23:30 do dia 29 em SP
      asst('hoje1', '2026-11-30T03:30:00Z', { out: 7 }), // 00:30 do dia 30
      asst('hoje2', '2026-11-30T20:00:00Z', { out: 3 }),
    ]);
    const c = new Consumo({ arquivosDeUso: () => ({ principal: f, subagentes: [] }) }, { agora: () => Date.parse('2026-11-30T22:00:00Z') });
    const d = c.detalhe('x')!;
    expect(d.dia).toBe('2026-11-30');
    expect(d.hoje.saida).toBe(10);
    expect(d.total.saida).toBe(110);
    expect(d.parcial).toBe(false); // arquivo inteiro lido
  });
});

describe('subagentes somam no pai e aparecem à parte', () => {
  it('total da sessão = principal + subagentes; por modelo junta todos; contexto é o da última chamada', () => {
    const p = join(dir, 'p.jsonl');
    const s1 = join(dir, 'agent-a1.jsonl');
    const s2 = join(dir, 'agent-a2.jsonl');
    escrever(p, [pessoa('2026-11-30T12:00:00Z'), asst('p1', '2026-11-30T12:00:01Z', { in: 1, out: 10, cw: 100, cr: 1000 }), asst('p2', '2026-11-30T12:05:00Z', { in: 2, out: 20, cw: 50, cr: 1100 })]);
    escrever(s1, [asst('s1a', '2026-11-30T12:01:00Z', { in: 5, out: 40, cw: 10, cr: 0 }, 'claude-haiku-5-5')]);
    escrever(s2, [asst('s2a', '2026-11-30T12:02:00Z', { in: 1, out: 1, cw: 0, cr: 0 })]);
    const c = new Consumo(
      {
        arquivosDeUso: () => ({
          principal: p,
          subagentes: [
            { agentId: 'a1', file: s1, description: 'procura', agentType: 'Explore' },
            { agentId: 'a2', file: s2 },
          ],
        }),
      },
      { agora: () => Date.parse('2026-11-30T13:00:00Z') },
    );
    const d = c.detalhe('x')!;
    expect(d.principal.hoje).toEqual({ entrada: 3, saida: 30, cacheEscrita: 150, cacheLeitura: 2100 });
    expect(d.hoje).toEqual({ entrada: 9, saida: 71, cacheEscrita: 160, cacheLeitura: 2100 });
    expect(d.subagentes.map((s) => s.agentId)).toEqual(['a1', 'a2']);
    expect(d.subagentes[0]).toMatchObject({ descricao: 'procura', tipo: 'Explore', contexto: 15 });
    expect(d.porModelo.map((m) => m.modelo)).toEqual(['claude-opus-5-5', 'claude-haiku-5-5']);
    expect(d.contexto).toBe(2 + 1100 + 50);
    expect(d.modeloAtual).toBe('claude-opus-5-5');
    // a última vez começa na mensagem da pessoa e inclui os subagentes
    expect(d.ultimaVez).toMatchObject({ saida: 71 });
    expect(c.resumo('x')).toEqual({ hoje: totalDe(d.hoje), contexto: 1152 });
  });

  it('sessão que não existe: null', () => {
    const c = new Consumo({ arquivosDeUso: () => null });
    expect(c.detalhe('x')).toBeNull();
    expect(c.resumo('x')).toBeUndefined();
  });
});

describe('leitura incremental', () => {
  it('só lê o que cresceu; linha pela metade espera a próxima vez', () => {
    const f = join(dir, 's.jsonl');
    escrever(f, [asst('a', '2026-11-30T12:00:00Z', { out: 1 }), asst('b', '2026-11-30T12:00:01Z', { out: 2 })]);
    const l = new LeitorDeUso(f);
    expect(l.atualizar()).toBe(true);
    const lidos1 = l.bytesLidos;
    expect(l.offset).toBe(lidos1);
    expect(l.atualizar()).toBe(false); // nada novo
    expect(l.bytesLidos).toBe(lidos1);

    const nova = asst('c', '2026-11-30T12:00:02Z', { out: 4 });
    appendFileSync(f, nova.slice(0, 40)); // em escrita
    l.atualizar();
    expect(l.registros.size).toBe(2);
    appendFileSync(f, nova.slice(40) + '\n');
    l.atualizar();
    expect(l.registros.size).toBe(3);
    // cada byte lido uma vez, mais a meia linha relida
    expect(l.bytesLidos).toBe(lidos1 + 40 + nova.length + 1);
  });

  it('arquivo grande: a primeira leitura pega só a janela do final, descartando a linha cortada', () => {
    const f = join(dir, 's.jsonl');
    const linhas = Array.from({ length: 200 }, (_, i) => asst(`m${i}`, '2026-11-30T12:00:00Z', { out: 1 }));
    escrever(f, linhas);
    const janela = 4000;
    const l = new LeitorDeUso(f, janela);
    l.atualizar();
    expect(l.bytesLidos).toBe(janela);
    expect(l.inteiro).toBe(false);
    expect(l.registros.size).toBeGreaterThan(5);
    expect(l.registros.size).toBeLessThan(200);
    expect(l.registros.has('m199')).toBe(true);
    somar(f, [asst('novo', '2026-11-30T12:01:00Z', { out: 9 })]);
    const antes = l.bytesLidos;
    l.atualizar();
    expect(l.registros.has('novo')).toBe(true);
    expect(l.bytesLidos - antes).toBeLessThan(janela);
  });

  it('a janela começou hoje: o número de hoje é marcado como parcial', () => {
    const f = join(dir, 's.jsonl');
    escrever(f, Array.from({ length: 100 }, (_, i) => asst(`m${i}`, '2026-11-30T12:00:00Z', { out: 1 })));
    const c = new Consumo({ arquivosDeUso: () => ({ principal: f, subagentes: [] }) }, { janela: 3000, agora: () => Date.parse('2026-11-30T15:00:00Z') });
    expect(c.detalhe('x')!.parcial).toBe(true);
    expect(c.resumo('x')!.parcial).toBe(true);
  });

  it('arquivo reescrito menor: começa de novo', () => {
    const f = join(dir, 's.jsonl');
    escrever(f, [asst('a', '2026-11-30T12:00:00Z', { out: 1 }), asst('b', '2026-11-30T12:00:01Z', { out: 2 })]);
    const l = new LeitorDeUso(f);
    l.atualizar();
    escrever(f, [asst('z', '2026-11-30T12:00:00Z', { out: 5 })]);
    l.atualizar();
    expect([...l.registros.keys()]).toEqual(['z']);
  });
});

describe('estimativa de custo', () => {
  it('preço por modelo, escrita de 5 min a 1,25× e de 1 h a 2× a entrada', () => {
    expect(modeloBase('claude-opus-5-5[1m]')).toBe('claude-opus-5-5');
    expect(modeloBase('claude-haiku-4-5-20251001')).toBe('claude-haiku-4-5');
    expect(precoDe('claude-opus-5-5')).toEqual({ entrada: 4, saida: 20, cacheLeitura: 0.2 });
    const r = registroDe(JSON.parse(asst('m', '2026-11-30T12:00:00Z', { in: 1e6, out: 1e6, cw: 2e6, cw1h: 1e6, cr: 1e6 })))!;
    // 4 + 20 + 0,2 + 1e6×4×1,25 + 1e6×4×2
    expect(custoDe(r)).toBeCloseTo(4 + 20 + 0.2 + 5 + 8, 6);
    expect(custoDe({ ...r, modelo: 'modelo-desconhecido' })).toBeUndefined();
  });
});
