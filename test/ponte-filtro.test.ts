// A sala mostra as sessões da lista ponte-sessoes.json (tenha o mod falado há pouco ou não) e só elas.
// Sessão fora da lista: 404 em tudo; mod fora da lista: 403.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte, BRIDGE_GRACE_MS } from '../server/ponte.ts';
import { Allowlist, parseAllowlist, readAllowlist, writeAllowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';

const TOKEN = 'b'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; // na lista, mod se apresenta nos testes
const B = 'bbbbbbbb-2222-4222-8222-222222222222'; // na lista, mod nunca falou (conversa parada)
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora da lista (conversa de outra pessoa)

function info(id: string, title: string): SessionInfo {
  return {
    id,
    projectSlug: 'C--repo',
    cwd: 'C:\\repo',
    title,
    titleSource: 'custom-title',
    state: 'PARADO',
    stateReason: 'parada',
    lastActivity: 1,
    subagents: [],
    archived: false,
    costume: 'gorro',
    filesTouched: [],
  };
}

const store: StoreLike = {
  getSnapshot: () => [info(A, 'Minha conversa'), info(B, 'Outra minha'), info(C, 'Conversa de outra pessoa')],
  getMessages: (id) => [{ id: 'm1', role: 'user', ts: 1, text: `segredo de ${id}` }],
  has: (id) => [A, B, C].includes(id),
};

let dir: string;
let server: Server;
let port: number;
let now: number;
let ponte: Ponte;
let app: ReturnType<typeof createApp>;

async function http(method: string, path: string, opts: { body?: unknown; ponte?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (opts.ponte || method !== 'GET') headers['x-sala'] = '1';
  if (opts.ponte) headers['x-sala-token'] = TOKEN;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sala-ponte-'));
  const file = join(dir, 'ponte-sessoes.json');
  writeFileSync(file, JSON.stringify({ sessoes: [{ id: A, nome: 'minha' }, { id: B }] }));
  now = 1_000_000_000;
  ponte = new Ponte(() => now);
  server = createServer((req, res) => void app.handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  app = createApp({
    host: '127.0.0.1',
    port,
    token: TOKEN,
    store,
    ponte,
    allowlist: new Allowlist(file, 0),
    loadConfig: () => DEFAULT_CONFIG,
    saveConfig: () => {},
    contactsFile: join(dir, 'contatos.json'),
  });
});

afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('mod de fora da lista', () => {
  it('registrar e respostas dão 403 para id fora da lista', async () => {
    expect((await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: C } })).status).toBe(403);
    expect((await http('GET', `/api/ponte/respostas?sessionId=${C}`, { ponte: true })).status).toBe(403);
    expect((await http('POST', '/api/ponte/confirmar', { ponte: true, body: { sessionId: C, id: 'x' } })).status).toBe(403);
    // e não passa a aparecer: a sala segue só com as da lista
    expect(((await http('GET', '/api/sessions')).body as SessionInfo[]).map((s) => s.id)).toEqual([A, B]);
  });

  it('o token continua obrigatório', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/ponte/registrar`, {
      method: 'POST',
      headers: { 'x-sala': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: A }),
    });
    expect(res.status).toBe(401);
  });
});

describe('/api/sessions', () => {
  it('sem nenhum mod conectado, a sala mostra as sessões da lista e esconde a de fora', async () => {
    const list = (await http('GET', '/api/sessions')).body as SessionInfo[];
    expect(list.map((s) => s.id)).toEqual([A, B]);
    expect(list.find((s) => s.id === A)!.ponteNome).toBe('minha');
  });

  it('mostra só quem está na lista, com o nome da lista, tenha o mod se apresentado ou não', async () => {
    expect((await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } })).status).toBe(200);
    const list = (await http('GET', '/api/sessions')).body as SessionInfo[];
    expect(list.map((s) => s.id)).toEqual([A, B]);
    expect(list[0].ponteNome).toBe('minha');
    expect(list[1].ponteNome).toBeUndefined();
  });

  it('a consulta do mod conta como contato: a ponte da sessão passa a conectada', async () => {
    expect((await http('GET', `/api/ponte/estado?sessionId=${B}`, { ponte: true })).body.conectada).toBe(false);
    expect((await http('GET', `/api/ponte/respostas?sessionId=${B}`, { ponte: true })).status).toBe(200);
    expect((await http('GET', `/api/ponte/estado?sessionId=${B}`, { ponte: true })).body.conectada).toBe(true);
    expect(((await http('GET', '/api/sessions')).body as SessionInfo[]).map((s) => s.id)).toEqual([A, B]);
  });

  it('passada a graça, a sessão da lista continua visível, só com a ponte desconectada', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    now += BRIDGE_GRACE_MS - 1000;
    expect(((await http('GET', '/api/sessions')).body as SessionInfo[]).map((s) => s.id)).toEqual([A, B]);
    now += 2000;
    expect(((await http('GET', '/api/sessions')).body as SessionInfo[]).map((s) => s.id)).toEqual([A, B]);
    expect((await http('GET', `/api/ponte/estado?sessionId=${A}`, { ponte: true })).body.conectada).toBe(false);
  });

  it('sair da lista esconde na hora, mesmo com contato recente', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    writeFileSync(join(dir, 'ponte-sessoes.json'), JSON.stringify({ sessoes: [{ id: B }] }));
    expect(((await http('GET', '/api/sessions')).body as SessionInfo[]).map((s) => s.id)).toEqual([B]);
    expect((await http('GET', `/api/sessions/${A}/messages`)).status).toBe(404);
  });

  it('lista malformada = ninguém', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    writeFileSync(join(dir, 'ponte-sessoes.json'), '{"sessoes": [ quebrado');
    expect((await http('GET', '/api/sessions')).body).toEqual([]);
  });
});

describe('gaveta: conversa e estado', () => {
  it('404 para sessão fora da lista, mesmo existindo no disco e com contato do mod', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    ponte.touch(C); // contato recente não basta: precisa estar na lista
    expect((await http('GET', `/api/sessions/${C}/messages`)).status).toBe(404);
    expect((await http('GET', `/api/ponte/estado?sessionId=${C}`, { ponte: true })).status).toBe(404);
    expect((await http('POST', '/api/ponte/enviar', { ponte: true, body: { sessionId: C, text: 'oi' } })).status).toBe(404);
  });

  it('funciona para sessão da lista mesmo sem contato do mod (conversa parada)', async () => {
    const m = await http('GET', `/api/sessions/${B}/messages`);
    expect(m.status).toBe(200);
    expect(m.body[0].text).toBe(`segredo de ${B}`);
    expect((await http('GET', `/api/ponte/estado?sessionId=${B}`, { ponte: true })).body.conectada).toBe(false);
    expect((await http('POST', '/api/ponte/enviar', { ponte: true, body: { sessionId: B, text: 'oi' } })).status).toBe(200);
  });

  it('funciona para sessão da lista com o mod conectado', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    const m = await http('GET', `/api/sessions/${A}/messages`);
    expect(m.status).toBe(200);
    expect(m.body[0].text).toBe(`segredo de ${A}`);
    expect((await http('GET', `/api/ponte/estado?sessionId=${A}`, { ponte: true })).body.conectada).toBe(true);
    expect((await http('POST', '/api/ponte/enviar', { ponte: true, body: { sessionId: A, text: 'oi' } })).status).toBe(200);
  });
});

describe('SSE', () => {
  it('o primeiro evento traz só as sessões da lista e o resumo só delas', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    // um mod que se apresentou e depois saiu da lista não pode aparecer no resumo
    ponte.touch(C);
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    let text = '';
    while (!text.includes('event: ponte\n')) text += new TextDecoder().decode((await reader.read()).value);
    while (!/event: ponte\ndata: .*\n\n/.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    ctrl.abort();
    const sessions = JSON.parse(/event: sessions\ndata: (.*)\n/.exec(text)![1]) as SessionInfo[];
    const resumo = JSON.parse(/event: ponte\ndata: (.*)\n/.exec(text)![1]);
    expect(sessions.map((s) => s.id)).toEqual([A, B]);
    // o resumo só tem quem teve contato; C teve, mas está fora da lista
    expect(Object.keys(resumo)).toEqual([A]);
    expect(text).not.toContain(C);
  });
});

describe('contatos sobrevivem a um reinício', () => {
  it('grava e recupera o último contato dentro da graça', async () => {
    await http('POST', '/api/ponte/registrar', { ponte: true, body: { sessionId: A } });
    app.close(); // grava
    const saved = JSON.parse(readFileSync(join(dir, 'contatos.json'), 'utf8'));
    expect(Object.keys(saved)).toEqual([A]);
    const p2 = new Ponte(() => now + 60_000);
    p2.restore(saved);
    expect(p2.recent(A)).toBe(true);
    const p3 = new Ponte(() => now + BRIDGE_GRACE_MS + 1);
    p3.restore(saved);
    expect(p3.recent(A)).toBe(false);
  });
});

describe('ponte-sessoes.json', () => {
  it('aceita o formato esperado, com nome opcional', () => {
    expect(parseAllowlist(JSON.stringify({ sessoes: [{ id: A.toUpperCase(), nome: '  minha ' }, { id: B }] }))).toEqual([
      { id: A, nome: 'minha' },
      { id: B },
    ]);
    expect(parseAllowlist('{"sessoes":[]}')).toEqual([]);
  });

  it('qualquer coisa fora do formato invalida o arquivo', () => {
    for (const bad of [
      '',
      '{nada',
      '[]',
      'null',
      '{}',
      '{"sessoes":{}}',
      '{"sessoes":[null]}',
      '{"sessoes":["' + A + '"]}',
      '{"sessoes":[{"id":"nao-e-uuid"}]}',
      `{"sessoes":[{"id":"${A}","nome":3}]}`,
    ]) {
      expect(parseAllowlist(bad), bad).toBeNull();
    }
  });

  it('ausente = null; gravação atômica cria a pasta e relê igual', () => {
    const file = join(dir, 'nova', 'pasta', 'ponte-sessoes.json');
    expect(readAllowlist(file)).toBeNull();
    writeAllowlist([{ id: A, nome: 'minha' }, { id: B }], file);
    expect(existsSync(file + `.${process.pid}.tmp`)).toBe(false);
    expect(readAllowlist(file)).toEqual([{ id: A, nome: 'minha' }, { id: B }]);
  });
});
