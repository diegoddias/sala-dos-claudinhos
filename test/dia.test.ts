// Números de hoje (servidor), Claude do dia, conquistas, comemorações e a rota GET /api/dia.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Dia, LeitorDoDia, PAUSA_MS, anotarLinha, chaveDoArquivo, horaLocal, numerosDoDia, type Acumulado } from '../server/dia.ts';
import { comemoracaoDe, deriveState, parseLines } from '../server/transcript.ts';
import { createApp, type DiaLike, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';
import {
  CRITERIOS, carregarAvisadas, carregarBravos, chaveAvisada, claudeDoDia, conquistasDe, conquistasNovas, criterioDoDia, eventosNovos,
  numerosZerados, ranking, salvarAvisadas, somarBravo, valorNoQuadro, valorPorExtenso, type Armazem, type Concorrente,
  type Numeros, type Vistos,
} from '../web/src/dia.ts';
import { soltouSobreODono } from '../web/src/hat.ts';
import { PLAQUINHA_LETRAS, textoDaPlaquinha } from '../web/src/enfeites.ts';

const FUSO = 'America/Sao_Paulo'; // UTC-3, sem horário de verão

/** Linha do Claude com ferramentas: [nome, id, input]. */
function claude(ts: string, tools: Array<[string, string, object?]> = []): object {
  return {
    type: 'assistant',
    timestamp: ts,
    message: { content: tools.length ? tools.map(([name, id, input]) => ({ type: 'tool_use', id, name, input: input ?? {} })) : [{ type: 'text', text: 'oi' }] },
  };
}
const pessoa = (ts: string) => ({ type: 'user', timestamp: ts, message: { content: 'faz isso' } });

function acumular(linhas: object[]): Map<string, Acumulado> {
  const m = new Map<string, Acumulado>();
  for (const l of linhas) anotarLinha(l, m, FUSO);
  return m;
}

describe('números do dia (servidor)', () => {
  it('usa o dia e a hora do fuso local: 02:30 UTC ainda é ontem às 23h30', () => {
    expect(horaLocal(Date.parse('2026-12-01T02:30:00Z'), FUSO)).toBe(23);
    const m = acumular([claude('2026-12-01T02:30:00Z'), claude('2026-12-01T03:10:00Z')]);
    expect([...m.keys()].sort()).toEqual(['2026-11-30', '2026-12-01']);
    expect(m.get('2026-11-30')!.coruja).toBe(true);
    expect(m.get('2026-12-01')!.madrugador).toBe(true); // 00:10 local
  });

  it('na virada da meia-noite o intervalo não atravessa para o dia novo', () => {
    // 23:58 e 00:02 locais (4 min de intervalo, mas em dias diferentes)
    const m = acumular([claude('2026-12-01T02:58:00Z'), claude('2026-12-01T03:02:00Z'), claude('2026-12-01T03:04:00Z')]);
    expect(numerosDoDia([m.get('2026-11-30')!]).ativoMs).toBe(0);
    expect(numerosDoDia([m.get('2026-12-01')!]).ativoMs).toBe(2 * 60_000);
  });

  it('soma só intervalos menores que 5 min e mede a maior sequência', () => {
    const t = (min: number) => new Date(Date.parse('2026-12-01T13:00:00Z') + min * 60_000).toISOString();
    // 0,4,8 (sequência de 8 min) | pausa de 5 min | 13,14 | pausa de 10 | 24
    const m = acumular([claude(t(0)), pessoa(t(4)), claude(t(8)), claude(t(13)), claude(t(14)), claude(t(24))]);
    const n = numerosDoDia([m.get('2026-12-01')!]);
    expect(n.ativoMs).toBe((4 + 4 + 1) * 60_000);
    expect(n.maiorSequenciaMs).toBe(8 * 60_000);
    expect(PAUSA_MS).toBe(5 * 60_000);
    expect(n.primeiroEm).toBe(Date.parse(t(0)));
    expect(n.madrugador || n.coruja).toBe(false); // 10h e 10h24 locais
  });

  it('conta ferramentas, arquivos distintos e agentes (subagentes juntos, sem repetir id)', () => {
    const ts = '2026-12-01T15:00:00Z';
    const principal = acumular([
      claude(ts, [['Edit', 't1', { file_path: 'C:\\repo\\a.ts' }], ['Write', 't2', { file_path: 'c:/repo/a.ts' }], ['Read', 't3'], ['Agent', 't4']]),
      claude(ts, [['Edit', 't1', { file_path: 'C:\\repo\\a.ts' }]]), // a mesma ferramenta repetida numa linha nova
    ]).get('2026-12-01')!;
    const sub = acumular([claude(ts, [['NotebookEdit', 's1', { notebook_path: '/x/n.ipynb' }], ['Task', 's2'], ['MultiEdit', 's3', { file_path: '/x/b.ts' }]])]).get('2026-12-01')!;
    const n = numerosDoDia([principal, sub]);
    expect(n.ferramentas).toBe(7);
    expect(n.arquivos).toBe(3);
    expect(n.agentes).toBe(2);
    expect(chaveDoArquivo('C:\\Repo\\X.ts')).toBe('c:/repo/x.ts');
  });

  it('sem eventos: tudo zero', () => {
    expect(numerosDoDia([])).toEqual({ ferramentas: 0, arquivos: 0, agentes: 0, ativoMs: 0, maiorSequenciaMs: 0, madrugador: false, coruja: false });
  });
});

describe('leitura incremental do dia', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sala-dia-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const linhas = (xs: object[]) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';

  it('lê só o que cresceu e junta os subagentes; esquece os dias passados', () => {
    const f = join(dir, 's.jsonl');
    const sf = join(dir, 'agent-x.jsonl');
    writeFileSync(f, linhas([claude('2026-11-30T15:00:00Z', [['Bash', 'old']]), claude('2026-12-01T15:00:00Z', [['Bash', 'a']])]));
    writeFileSync(sf, linhas([claude('2026-12-01T15:02:00Z', [['Agent', 'b']])]));
    let agora = Date.parse('2026-12-01T16:00:00Z');
    const dia = new Dia({ arquivosDeUso: (id) => (id === 's' ? { principal: f, subagentes: [{ agentId: 'x', file: sf }] } : null) }, { fuso: FUSO, agora: () => agora });
    const d1 = dia.daSessao('s')!;
    expect(d1).toMatchObject({ sessionId: 's', ferramentas: 2, agentes: 1, ativoMs: 2 * 60_000, parcial: false });
    expect(dia.hoje()).toBe('2026-12-01');
    appendFileSync(f, linhas([claude('2026-12-01T15:03:00Z', [['Edit', 'c', { file_path: '/a' }]])]));
    expect(dia.daSessao('s')).toMatchObject({ ferramentas: 3, arquivos: 1, ativoMs: 3 * 60_000 });
    expect(dia.daSessao('outra')).toBeNull();
    // virou o dia: zera
    agora = Date.parse('2026-12-02T12:00:00Z');
    expect(dia.daSessao('s')).toMatchObject({ ferramentas: 0, ativoMs: 0 });
  });

  it('não relê bytes e marca parcial quando a janela começou hoje', () => {
    const f = join(dir, 'g.jsonl');
    const muitas = Array.from({ length: 50 }, (_, i) => claude(`2026-12-01T15:${String(i).padStart(2, '0')}:00Z`, [['Bash', `t${i}`]]));
    writeFileSync(f, linhas(muitas));
    const l = new LeitorDoDia(f, 400, FUSO);
    l.atualizar();
    const lidos = l.bytesLidos;
    expect(l.inteiro).toBe(false);
    l.atualizar();
    expect(l.bytesLidos).toBe(lidos);
    const dia = new Dia({ arquivosDeUso: () => ({ principal: f, subagentes: [] }) }, { fuso: FUSO, janela: 400, agora: () => Date.parse('2026-12-01T18:00:00Z') });
    expect(dia.daSessao('g')!.parcial).toBe(true);
  });
});

describe('comemorações no transcript', () => {
  const ok = { content: 'ok' };
  it('commit, push e testes que passaram; erro; nada para o resto', () => {
    expect(comemoracaoDe('Bash', { command: 'git commit -m "x"' }, ok)).toBe('commit');
    expect(comemoracaoDe('Bash', { command: 'git add . && git commit -m x && git push' }, ok)).toBe('push');
    expect(comemoracaoDe('PowerShell', { command: 'git push origin main' }, ok)).toBe('push');
    for (const c of ['npm test', 'npx vitest run', 'jest', 'pytest -q', 'dotnet test', 'go test ./...']) expect(comemoracaoDe('Bash', { command: c }, { content: 'Tests 532 passed' })).toBe('testes');
    expect(comemoracaoDe('Bash', { command: 'npm test 2>&1 | tail' }, { content: 'Tests  2 failed | 530 passed' })).toBeNull();
    expect(comemoracaoDe('Bash', { command: 'npm test' }, { content: [{ type: 'text', text: 'FAIL test/x.test.ts' }] })).toBeNull();
    expect(comemoracaoDe('Bash', { command: 'git commit -m x' }, { is_error: true, content: 'nothing to commit' })).toBe('erro');
    expect(comemoracaoDe('Edit', { file_path: '/a' }, { is_error: true, content: 'String to replace not found' })).toBe('erro');
    expect(comemoracaoDe('Bash', { command: 'ls' }, ok)).toBeNull();
    expect(comemoracaoDe('Read', { file_path: '/a' }, ok)).toBeNull();
    expect(comemoracaoDe('Bash', { command: 'npm test', run_in_background: true }, ok)).toBeNull();
    // recusa da pessoa não é erro da ferramenta
    expect(comemoracaoDe('Bash', { command: 'rm x' }, { is_error: true, content: "The user doesn't want to proceed with this tool use." })).toBeNull();
    expect(comemoracaoDe('Bash', { command: 'x' }, { is_error: true, content: '[Request interrupted by user for tool use]' })).toBeNull();
  });

  it('deriveState guarda o último de cada tipo, com o horário do resultado', () => {
    const L = (o: object) => JSON.stringify(o);
    const uso = (ts: string, id: string, command: string) => L({ type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
    const res = (ts: string, id: string, extra: object = {}) => L({ type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', ...extra }] } });
    const e = parseLines([
      uso('2026-12-01T15:00:00Z', 'a', 'npm test'), res('2026-12-01T15:00:05Z', 'a'),
      uso('2026-12-01T15:01:00Z', 'b', 'git commit -m x'), res('2026-12-01T15:01:02Z', 'b'),
      uso('2026-12-01T15:02:00Z', 'c', 'npm run build'), res('2026-12-01T15:02:09Z', 'c', { is_error: true }),
    ]);
    const d = deriveState(e, { now: Date.parse('2026-12-01T15:03:00Z') });
    expect(d.festa).toEqual({ tipo: 'commit', em: Date.parse('2026-12-01T15:01:02Z') });
    expect(d.tropeco).toEqual({ em: Date.parse('2026-12-01T15:02:09Z') });
    expect(deriveState(parseLines([uso('2026-12-01T15:00:00Z', 'a', 'git push')]), { now: 0 }).festa).toBeUndefined(); // sem resultado ainda
  });
});

describe('Claude do dia', () => {
  const n = (o: Partial<Numeros>): Numeros => ({ ...numerosZerados(), ...o });
  const c = (id: string, o: Partial<Numeros>, nome = id): Concorrente => ({ id, nome, costume: 'nenhuma', n: n(o) });

  it('o critério troca a cada dia, é o mesmo o dia todo e passa por todos', () => {
    const manha = criterioDoDia(new Date(2026, 11, 1, 0, 5));
    expect(criterioDoDia(new Date(2026, 11, 1, 23, 55)).id).toBe(manha.id);
    const semana = Array.from({ length: 5 }, (_, i) => criterioDoDia(new Date(2026, 11, 1 + i, 12)).id);
    expect(new Set(semana).size).toBe(5);
    expect(criterioDoDia(new Date(2026, 11, 6, 12)).id).toBe(semana[0]);
    expect(CRITERIOS.map((k) => k.id).sort()).toEqual(['agentes', 'arquivos', 'bravo', 'ferramentas', 'lida']);
  });

  it('ranking do maior para o menor; empate: quem chegou primeiro', () => {
    const arq = CRITERIOS.find((k) => k.id === 'arquivos')!;
    const lista = [c('a', { arquivos: 5, primeiroEm: 300 }), c('b', { arquivos: 9, primeiroEm: 500 }), c('c', { arquivos: 5, primeiroEm: 100 }), c('d', { arquivos: 5 })];
    expect(ranking(lista, arq).map((x) => x.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(claudeDoDia(lista, arq)!.id).toBe('b');
    expect(claudeDoDia([c('a', { arquivos: 3, primeiroEm: 9 }), c('b', { arquivos: 3, primeiroEm: 2 })], arq)!.id).toBe('b');
  });

  it('ninguém com número acima de zero: não há Claude do dia', () => {
    const lida = CRITERIOS.find((k) => k.id === 'lida')!;
    expect(claudeDoDia([c('a', { ferramentas: 10 }), c('b', {})], lida)).toBeNull();
    expect(claudeDoDia([], lida)).toBeNull();
  });

  it('formata o número no quadro e por extenso', () => {
    const lida = CRITERIOS.find((k) => k.id === 'lida')!;
    expect(valorNoQuadro(lida, n({ ativoMs: 125 * 60_000 }))).toBe('2H05');
    expect(valorNoQuadro(lida, n({ ativoMs: 45 * 60_000 }))).toBe('45MIN');
    expect(valorPorExtenso(lida, n({ ativoMs: 125 * 60_000 }))).toBe('2 h 05');
    expect(valorPorExtenso(CRITERIOS.find((k) => k.id === 'bravo')!, n({ bravo: 1 }))).toBe('1 vez');
  });

  it('a plaquinha do quadrinho: só o apelido (sem o número); sem vencedor, VAGA', () => {
    const r = (nome: string, valor: string) => ({ nome, costume: 'cartola', valor, rotulo: 'NA LIDA' });
    expect(textoDaPlaquinha(r('Pinpad', '2H05'))).toBe('PINPAD');
    expect(textoDaPlaquinha(r('Portal do agente', '2H05'))).toBe('PORTAL DO.');
    expect(textoDaPlaquinha(r('Bot de vendas', '45MIN'))).toBe('BOT DE VEN.');
    expect(textoDaPlaquinha(r('Bot', '45MIN'))).toBe('BOT');
    expect(textoDaPlaquinha(r('Atendimento', '9'))).toBe('ATENDIMENTO');
    expect(textoDaPlaquinha(null)).toBe('VAGA');
    expect(textoDaPlaquinha(r('Pinpad', '2H05')).length).toBeLessThanOrEqual(PLAQUINHA_LETRAS);
  });
});

describe('conquistas', () => {
  const n = (o: Partial<Numeros>): Numeros => ({ ...numerosZerados(), ...o });
  it('cada uma no seu limite', () => {
    expect(conquistasDe(n({}))).toEqual([]);
    const ids = (o: Partial<Numeros>) => conquistasDe(n(o)).map((q) => q.id);
    expect(ids({ maiorSequenciaMs: 2 * 3600_000 - 1, ativoMs: 5 * 3600_000 })).toEqual([]);
    expect(ids({ maiorSequenciaMs: 2 * 3600_000 })).toEqual(['maratonista']);
    expect(ids({ ferramentas: 99 })).toEqual([]);
    expect(ids({ ferramentas: 100 })).toEqual(['cem']);
    expect(ids({ madrugador: true, coruja: true })).toEqual(['madrugador', 'coruja']);
    expect(ids({ agentes: 5, arquivos: 20, bravo: 3 })).toEqual(['espionagem', 'escritor', 'pavio']);
    expect(ids({ agentes: 4, arquivos: 19, bravo: 2 })).toEqual([]);
  });

  it('só as ainda não avisadas', () => {
    const lista: Concorrente[] = [{ id: 's1', nome: 'Pinpad', costume: 'x', n: n({ ferramentas: 120, coruja: true }) }];
    const novas = conquistasNovas(lista, new Set([chaveAvisada('s1', 'cem')]));
    expect(novas.map((q) => `${q.nome}:${q.conquista.nome}`)).toEqual(['Pinpad:Coruja']);
  });

  it('guarda bravos e avisadas por dia, e esquece no dia seguinte', () => {
    const mem = new Map<string, string>();
    const a: Armazem = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
    expect(somarBravo('s1', '2026-12-01', a)).toBe(1);
    expect(somarBravo('s1', '2026-12-01', a)).toBe(2);
    expect(carregarBravos('2026-12-01', a)).toEqual({ s1: 2 });
    expect(carregarBravos('2026-12-02', a)).toEqual({});
    salvarAvisadas('2026-12-01', new Set(['s1:cem']), a);
    expect([...carregarAvisadas('2026-12-01', a)]).toEqual(['s1:cem']);
    expect(carregarAvisadas('2026-12-02', a).size).toBe(0);
    // armazenamento quebrado: segue sem guardar
    const ruim: Armazem = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(somarBravo('s1', '2026-12-01', ruim)).toBe(1);
    expect(carregarAvisadas('2026-12-01', ruim).size).toBe(0);
    mem.set('sala-bravos-do-dia', '{estragado');
    expect(carregarBravos('2026-12-01', a)).toEqual({});
  });
});

describe('efeitos novos desde a abertura', () => {
  it('a primeira vez só anota; depois anima só o que é novo e posterior à abertura', () => {
    const v: Vistos = new Map();
    const s = (festa?: number, tropeco?: number, tipo: 'commit' | 'push' | 'testes' = 'commit') => ({
      id: 'a', ...(festa ? { festa: { tipo, em: festa } } : {}), ...(tropeco ? { tropeco: { em: tropeco } } : {}),
    });
    expect(eventosNovos(v, [s(50, 40)], 100)).toEqual([]);
    expect(eventosNovos(v, [s(50, 40)], 100)).toEqual([]);
    expect(eventosNovos(v, [s(150, 40, 'push')], 100)).toEqual([{ id: 'a', tipo: 'push', em: 150 }]);
    expect(eventosNovos(v, [s(150, 160)], 100)).toEqual([{ id: 'a', tipo: 'erro', em: 160 }]);
    expect(eventosNovos(v, [s(150, 160)], 100)).toEqual([]);
    // sessão nova com festa antiga: não reanima
    expect(eventosNovos(v, [{ id: 'b', festa: { tipo: 'testes', em: 500 } }], 100)).toEqual([]);
    // evento de antes da abertura que só apareceu agora: não anima
    const w: Vistos = new Map();
    eventosNovos(w, [{ id: 'c' }], 1000);
    expect(eventosNovos(w, [{ id: 'c', festa: { tipo: 'commit', em: 900 } }], 1000)).toEqual([]);
  });
});

describe('chapéu devolvido ao dono', () => {
  const dono = { id: 'dono', x: 100, y: 100, top: 80 };
  const outro = { id: 'outro', x: 140, y: 100, top: 80 };
  it('em cima do corpo ou da cabeça do dono, com folguinha', () => {
    expect(soltouSobreODono(100, 90, 'dono', [dono, outro])).toBe(true);
    expect(soltouSobreODono(100, 78, 'dono', [dono, outro])).toBe(true); // um pouco acima da cabeça
    expect(soltouSobreODono(112, 95, 'dono', [dono, outro])).toBe(true); // na folga do lado
    expect(soltouSobreODono(100, 60, 'dono', [dono, outro])).toBe(false); // longe, acima
    expect(soltouSobreODono(120, 90, 'dono', [dono, outro])).toBe(false); // no vão entre os dois
  });
  it('em cima de outro claudinho, não: cai no chão', () => {
    expect(soltouSobreODono(140, 90, 'dono', [dono, outro])).toBe(false);
    // o outro na frente (pés mais embaixo) no mesmo ponto ganha
    const frente = { id: 'outro', x: 104, y: 108, top: 88 };
    expect(soltouSobreODono(102, 95, 'dono', [dono, frente])).toBe(false);
    expect(soltouSobreODono(100, 90, 'dono', [])).toBe(false);
  });
});

describe('GET /api/dia', () => {
  const TOKEN = 'd'.repeat(64);
  const A = 'aaaaaaaa-1111-4111-8111-111111111111';
  const C = 'cccccccc-3333-4333-8333-333333333333';
  const info = (id: string): SessionInfo => ({ id, projectSlug: 'p', title: id, titleSource: 'id', state: 'PARADO', stateReason: '', lastActivity: 1, subagents: [], archived: false, costume: 'gorro', filesTouched: [] });
  const store: StoreLike = { getSnapshot: () => [info(A), info(C)], getMessages: () => [], has: (id) => id === A || id === C };
  const pedidos: string[] = [];
  const dia: DiaLike = {
    hoje: () => '2026-12-01',
    daSessao: (id) => {
      pedidos.push(id);
      return { sessionId: id, ferramentas: 3, arquivos: 1, agentes: 0, ativoMs: 60_000, maiorSequenciaMs: 60_000, madrugador: false, coruja: false, parcial: false };
    },
  };
  let server: Server;
  let port: number;
  let app: ReturnType<typeof createApp>;
  const get = (path: string, host?: string) =>
    new Promise<{ status: number; body: any }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, headers: { host: host ?? `127.0.0.1:${port}` } }, (res) => {
        let t = '';
        res.on('data', (c) => (t += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: t ? JSON.parse(t) : null }));
      });
      req.on('error', reject);
      req.end();
    });
  let dir: string;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'sala-dia-rota-'));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'ponte-sessoes.json');
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }] }));
    const ponte = new Ponte();
    server = createServer((req, res) => void app.handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
    app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte, allowlist: new Allowlist(file, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, dia });
    ponte.touch(A);
    pedidos.length = 0;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true, force: true });
  });

  it('só as sessões da lista, só números', async () => {
    const r = await get('/api/dia');
    expect(r.status).toBe(200);
    expect(r.body.dia).toBe('2026-12-01');
    expect(r.body.sessoes.map((s: { sessionId: string }) => s.sessionId)).toEqual([A]);
    expect(pedidos).toEqual([A]);
    for (const v of Object.values(r.body.sessoes[0])) expect(['string', 'number', 'boolean']).toContain(typeof v);
  });

  it('Host de fora é recusado; sem o módulo, 503', async () => {
    expect((await get('/api/dia', 'evil.example:80')).status).toBe(403);
    await new Promise<void>((r) => server.close(() => r()));
    server = createServer((req, res) => void app.handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
    app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(join(dir, 'ponte-sessoes.json'), 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {} });
    expect((await get('/api/dia')).status).toBe(503);
  });
});
