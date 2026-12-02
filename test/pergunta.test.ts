// Perguntas com opções (AskUserQuestion) respondidas pela sala: formato, validação e as rotas.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte, QUESTION_STALE_MS } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { buildAnswers, parseQuestions, MAX_OTHER_CHARS, type Question } from '../server/pergunta.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';

const TOKEN = 'c'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; // na lista
const B = 'bbbbbbbb-2222-4222-8222-222222222222'; // na lista, mod nunca falou
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora da lista
const TU = 'toolu_01ABCdef';

const ASK = [
  {
    question: 'Qual biblioteca usar?',
    header: 'Biblioteca',
    multiSelect: false,
    options: [
      { label: 'date-fns', description: 'leve' },
      { label: 'dayjs', description: 'API do moment' },
    ],
  },
  {
    question: 'Quais recursos ligar?',
    header: 'Recursos',
    multiSelect: true,
    options: [
      { label: 'Cache', description: '' },
      { label: 'Logs', description: 'só tipos' },
      { label: 'Métricas', description: 'Prometheus', preview: '<pre>grande</pre>' },
    ],
  },
];

describe('parseQuestions', () => {
  it('aceita o formato do AskUserQuestion e deixa a prévia de fora', () => {
    const q = parseQuestions(ASK)!;
    expect(q).toHaveLength(2);
    expect(q[0]).toEqual({
      question: 'Qual biblioteca usar?',
      header: 'Biblioteca',
      multiSelect: false,
      options: [
        { label: 'date-fns', description: 'leve' },
        { label: 'dayjs', description: 'API do moment' },
      ],
    });
    expect(q[1]!.options[2]).toEqual({ label: 'Métricas', description: 'Prometheus' });
    expect(q[1]!.options[0]).toEqual({ label: 'Cache' });
  });

  it('recusa o que está fora do formato', () => {
    const one = ASK[0]!;
    for (const bad of [
      null,
      [],
      {},
      [one, one], // duas perguntas iguais: a resposta é indexada pelo texto
      [{ ...one, question: '' }],
      [{ ...one, question: 'x'.repeat(3000) }],
      [{ ...one, header: 'x'.repeat(100) }],
      [{ ...one, multiSelect: 'sim' }],
      [{ ...one, options: [{ label: 'a' }, { label: 'a' }] }],
      [{ ...one, options: [{ label: 3 }] }],
      [{ ...one, options: Array.from({ length: 7 }, (_, i) => ({ label: `o${i}` })) }],
      [one, one, one, one, one],
    ]) {
      expect(parseQuestions(bad), JSON.stringify(bad)?.slice(0, 80)).toBeNull();
    }
  });
});

describe('buildAnswers', () => {
  const qs = parseQuestions(ASK) as Question[];

  it('monta { pergunta: resposta } com várias escolhas separadas por vírgula, na ordem das opções', () => {
    const r = buildAnswers(qs, [{ escolhas: ['dayjs'] }, { escolhas: ['Métricas', 'Cache'] }]);
    expect(r).toEqual({ ok: true, answers: { 'Qual biblioteca usar?': 'dayjs', 'Quais recursos ligar?': 'Cache, Métricas' } });
  });

  it('Outro vira texto livre; em várias escolhas vai no fim', () => {
    expect(buildAnswers(qs, [{ escolhas: [], outro: '  luxon  ' }, { escolhas: ['Logs'], outro: 'tracing' }])).toEqual({
      ok: true,
      answers: { 'Qual biblioteca usar?': 'luxon', 'Quais recursos ligar?': 'Logs, tracing' },
    });
  });

  it('recusa resposta incompleta, fora das opções ou dupla em pergunta de uma escolha', () => {
    const cases: unknown[] = [
      undefined,
      [{ escolhas: ['dayjs'] }],
      [{ escolhas: [] }, { escolhas: ['Cache'] }],
      [{ escolhas: ['moment'] }, { escolhas: ['Cache'] }],
      [{ escolhas: ['dayjs', 'date-fns'] }, { escolhas: ['Cache'] }],
      [{ escolhas: ['dayjs'], outro: 'luxon' }, { escolhas: ['Cache'] }],
      [{ escolhas: ['dayjs'] }, { escolhas: ['Cache', 'Cache'] }],
      [{ escolhas: ['dayjs'] }, { escolhas: [3] }],
      [{ escolhas: ['dayjs'] }, { escolhas: [], outro: 'x'.repeat(MAX_OTHER_CHARS + 1) }],
      [{ escolhas: ['dayjs'] }, { escolhas: [], outro: '   ' }],
      [null, { escolhas: ['Cache'] }],
    ];
    for (const c of cases) expect(buildAnswers(qs, c).ok, JSON.stringify(c)?.slice(0, 80)).toBe(false);
  });

  it('pergunta sem opções aceita só o texto livre', () => {
    const open = parseQuestions([{ question: 'Nome do branch?', header: 'Branch', multiSelect: false, options: [] }])!;
    expect(buildAnswers(open, [{ escolhas: [], outro: 'feat/x' }])).toEqual({ ok: true, answers: { 'Nome do branch?': 'feat/x' } });
    expect(buildAnswers(open, [{ escolhas: [] }]).ok).toBe(false);
  });
});

// ---- rotas ----

function info(id: string): SessionInfo {
  return {
    id,
    projectSlug: 'C--repo',
    title: 't',
    titleSource: 'custom-title',
    state: 'DUVIDA',
    stateReason: 'pergunta',
    lastActivity: 1,
    subagents: [],
    archived: false,
    costume: 'gorro',
    filesTouched: [],
  };
}

const store: StoreLike = {
  getSnapshot: () => [info(A), info(B), info(C)],
  getMessages: () => [],
  has: (id) => [A, B, C].includes(id),
};

let server: Server;
let port: number;
let now: number;
let app: ReturnType<typeof createApp>;

async function http(method: string, path: string, opts: { body?: unknown; ponte?: boolean; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.ponte !== false) {
    headers['x-sala'] = '1';
    headers['x-sala-token'] = TOKEN;
  }
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const publish = (sessionId = A, toolUseId = TU, questions: unknown = ASK) =>
  http('POST', '/api/ponte/pergunta', { body: { sessionId, toolUseId, questions } });
const poll = (sessionId = A, toolUseId = TU) =>
  http('GET', `/api/ponte/pergunta-resposta?sessionId=${sessionId}&toolUseId=${toolUseId}`);
const answer = (respostas: unknown, sessionId = A, toolUseId = TU) =>
  http('POST', '/api/ponte/responder-pergunta', { body: { sessionId, toolUseId, respostas } });
const estado = (sessionId = A) => http('GET', `/api/ponte/estado?sessionId=${sessionId}`);

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sala-pergunta-'));
  const file = join(dir, 'ponte-sessoes.json');
  writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }, { id: B }] }));
  now = 2_000_000_000;
  server = createServer((req, res) => void app.handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  app = createApp({
    host: '127.0.0.1',
    port,
    token: TOKEN,
    store,
    ponte: new Ponte(() => now),
    allowlist: new Allowlist(file, 0),
    loadConfig: () => DEFAULT_CONFIG,
    saveConfig: () => {},
  });
});

afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('pergunta pela ponte', () => {
  it('do começo ao fim: o mod publica, a sala responde, o mod busca e encerra', async () => {
    expect((await publish()).status).toBe(200);
    const e1 = (await estado()).body;
    expect(e1.pergunta.status).toBe('aberta');
    expect(e1.pergunta.toolUseId).toBe(TU);
    expect(e1.pergunta.questions[1].multiSelect).toBe(true);
    expect((await poll()).body).toEqual({});

    const r = await answer([{ escolhas: ['date-fns'] }, { escolhas: ['Logs'], outro: 'tracing' }]);
    expect(r).toEqual({ status: 200, body: { ok: true, status: 'respondida' } });
    expect((await estado()).body.pergunta.status).toBe('respondida');
    // responder duas vezes não vale
    expect((await answer([{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }])).status).toBe(409);

    expect((await poll()).body).toEqual({ answers: { 'Qual biblioteca usar?': 'date-fns', 'Quais recursos ligar?': 'Logs, tracing' } });
    expect((await http('POST', '/api/ponte/pergunta-encerrar', { body: { sessionId: A, toolUseId: TU, como: 'sala' } })).status).toBe(200);
    expect((await estado()).body.pergunta.status).toBe('entregue');
    expect((await poll()).body).toEqual({ encerrada: true });
  });

  it('respondida no app: a sala vê e não consegue mais responder', async () => {
    await publish();
    await http('POST', '/api/ponte/pergunta-encerrar', { body: { sessionId: A, toolUseId: TU, como: 'app' } });
    expect((await estado()).body.pergunta.status).toBe('respondida-no-app');
    expect((await answer([{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }])).status).toBe(409);
  });

  it('resposta inválida dá 400 e a pergunta continua aberta', async () => {
    await publish();
    const r = await answer([{ escolhas: ['moment'] }, { escolhas: ['Logs'] }]);
    expect(r.status).toBe(400);
    expect(r.body.erro).toBe('escolha fora das opções');
    expect((await estado()).body.pergunta.status).toBe('aberta');
  });

  it('pergunta de outra vez (toolUseId diferente) não é respondida', async () => {
    await publish();
    expect((await answer([{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }], A, 'toolu_outra')).status).toBe(404);
  });

  it('a nova pergunta toma o lugar da anterior', async () => {
    await publish();
    await publish(A, 'toolu_02');
    expect((await poll(A, TU)).body).toEqual({ encerrada: true });
    expect((await estado()).body.pergunta.toolUseId).toBe('toolu_02');
  });

  it('some da sala se o mod parar de perguntar', async () => {
    await publish();
    now += QUESTION_STALE_MS + 1;
    expect((await estado()).body.pergunta).toBeUndefined();
    expect((await answer([{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }])).status).toBe(404);
  });

  it('mod de fora da lista leva 403 em todas as rotas da pergunta', async () => {
    expect((await publish(C)).status).toBe(403);
    expect((await poll(C)).status).toBe(403);
    expect((await http('POST', '/api/ponte/pergunta-encerrar', { body: { sessionId: C, toolUseId: TU, como: 'app' } })).status).toBe(403);
  });

  it('a sala só responde sessão com ponte', async () => {
    await publish();
    expect((await answer([{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }], C)).status).toBe(404);
    expect((await answer([{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }], B)).status).toBe(404);
  });

  it('perguntas fora do formato e ids estranhos dão 400', async () => {
    expect((await publish(A, TU, [{ question: '' }])).status).toBe(400);
    expect((await publish(A, '../x')).status).toBe(400);
    expect((await http('GET', `/api/ponte/pergunta-resposta?sessionId=${A}&toolUseId=a%20b`)).status).toBe(400);
    expect((await http('POST', '/api/ponte/pergunta-encerrar', { body: { sessionId: A, toolUseId: TU, como: 'talvez' } })).status).toBe(400);
  });

  it('exige token, x-sala, Host e Origin como as outras rotas da ponte', async () => {
    await publish();
    const body = { sessionId: A, toolUseId: TU, respostas: [{ escolhas: ['dayjs'] }, { escolhas: ['Logs'] }] };
    const sem = (h: Record<string, string>) => http('POST', '/api/ponte/responder-pergunta', { body, ponte: false, headers: h });
    expect((await sem({ 'x-sala': '1' })).status).toBe(401);
    expect((await sem({ 'x-sala-token': TOKEN })).status).toBe(403);
    expect((await sem({ 'x-sala': '1', 'x-sala-token': TOKEN, origin: 'https://exemplo.com' })).status).toBe(403);
    expect((await estado()).body.pergunta.status).toBe('aberta');
  });

  it('o resumo do SSE leva só o id da pergunta aberta, sem texto', () => {
    const p = new Ponte(() => now);
    p.touch(A);
    p.openQuestion(A, TU, parseQuestions(ASK)!);
    const s = JSON.stringify(p.summary());
    expect(JSON.parse(s)[A].pergunta).toBe(TU);
    expect(s).not.toContain('biblioteca');
  });

  it('nunca registra o conteúdo', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spyLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    await publish();
    await answer([{ escolhas: [] , outro: 'segredo-xyz' }, { escolhas: ['Logs'] }]);
    await poll();
    const all = [...spy.mock.calls, ...spyLog.mock.calls].flat().join(' ');
    expect(all).not.toContain('segredo-xyz');
    expect(all).not.toContain('biblioteca');
    spy.mockRestore();
    spyLog.mockRestore();
  });
});
