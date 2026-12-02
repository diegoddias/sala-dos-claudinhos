// "Chamar uma conversa para a sala" e "tirar da sala": a lista de candidatas (sem conteúdo), as rotas
// com as mesmas proteções das outras escritas, e a lista da ponte gravada só em arquivo temporário.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist, readAllowlist } from '../server/allowlist.ts';
import { candidatas, chamar, tirar, MAX_CANDIDATAS } from '../server/chamar.ts';
import { MAX_NOME, validarNome } from '../shared/ponte-lista.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';

const TOKEN = 'd'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; // já na sala
const B = 'bbbbbbbb-2222-4222-8222-222222222222'; // fora, recente
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora, mais antiga
const VELHA = 'eeeeeeee-5555-4555-8555-555555555555'; // mais de 30 dias: entra em "todo o período"
const NAO_EXISTE = 'ffffffff-6666-4666-8666-666666666666';
const AGORA = Date.parse('2026-12-01T12:00:00Z');
const DIA = 86_400_000;

const info = (id: string, lastActivity: number, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id, projectSlug: 'C--proj', title: `Título ${id.slice(0, 4)}`, titleSource: 'desktop', state: 'PARADO', stateReason: '', lastActivity,
  subagents: [], archived: false, costume: 'gorro', filesTouched: ['segredo.ts'], gitBranch: 'main', ...extra,
});

describe('validarNome', () => {
  it('opcional, aparado, no máximo MAX_NOME', () => {
    expect(validarNome(undefined)).toEqual({ ok: true });
    expect(validarNome('   ')).toEqual({ ok: true });
    expect(validarNome('  Pinpad  ')).toEqual({ ok: true, nome: 'Pinpad' });
    expect(validarNome('x'.repeat(MAX_NOME))).toEqual({ ok: true, nome: 'x'.repeat(MAX_NOME) });
    expect(validarNome('x'.repeat(MAX_NOME + 1)).ok).toBe(false);
  });
  it('recusa o que não é texto e caractere de controle', () => {
    expect(validarNome(12).ok).toBe(false);
    expect(validarNome({}).ok).toBe(false);
    expect(validarNome('a\nb').ok).toBe(false);
    expect(validarNome('a\u0000').ok).toBe(false);
    expect(validarNome('a\u202eb').ok).toBe(false);
    expect(validarNome('a\u0085').ok).toBe(false);
  });
});

describe('candidatas', () => {
  it('só as fora da lista, de todo o período, mais recentes primeiro, sem conteúdo', () => {
    const snap = [info(C, AGORA - 3 * DIA, { cwd: 'C:\\Github\\c' }), info(A, AGORA), info(VELHA, AGORA - 31 * DIA), info(B, AGORA - 60_000)];
    const r = candidatas(snap, new Map([[A, undefined]]), AGORA);
    expect(r.map((c) => c.id)).toEqual([B, C, VELHA]);
    expect(r[1]).toEqual({ id: C, titulo: 'Título cccc', cwd: 'C:\\Github\\c', lastActivity: AGORA - 3 * DIA });
    expect(Object.keys(r[0]).sort()).toEqual(['id', 'lastActivity', 'titulo']);
  });
  it('título longo encurtado e numa linha só', () => {
    const r = candidatas([info(B, AGORA, { title: 'linha um\nlinha dois ' + 'x'.repeat(200) })], new Map(), AGORA);
    expect(r[0].titulo.length).toBeLessThanOrEqual(80);
    expect(r[0].titulo).toMatch(/^linha um linha dois x+…$/);
  });
  it('id na lista em maiúsculas ou no snapshot em maiúsculas: comparação sem caixa', () => {
    const r = candidatas([info(A.toUpperCase(), AGORA), info(B.toUpperCase(), AGORA)], new Map([[A, undefined]]), AGORA);
    expect(r.map((c) => c.id)).toEqual([B]);
  });
  it('tem teto', () => {
    const snap = Array.from({ length: MAX_CANDIDATAS + 20 }, (_, i) => info(`${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`, AGORA - i));
    expect(candidatas(snap, new Map(), AGORA)).toHaveLength(MAX_CANDIDATAS);
  });
});

describe('chamar e tirar no arquivo', () => {
  let dir: string;
  let file: string;
  const existe = (id: string) => id === B || id === C || id === A;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sala-chamar-'));
    file = join(dir, 'ponte-sessoes.json');
  });

  it('arquivo ausente: cria com a conversa', () => {
    const r = chamar(file, B.toUpperCase(), ' Pinpad ', existe);
    expect(r).toEqual({ ok: true, entry: { id: B, nome: 'Pinpad' } });
    expect(readAllowlist(file)).toEqual([{ id: B, nome: 'Pinpad' }]);
  });

  it('acrescenta sem mexer nas outras; recusa repetida', () => {
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A, nome: 'A' }] }));
    expect(chamar(file, B, undefined, existe).ok).toBe(true);
    expect(readAllowlist(file)).toEqual([{ id: A, nome: 'A' }, { id: B }]);
    expect(chamar(file, B, 'outro', existe)).toMatchObject({ ok: false, status: 409 });
  });

  it('id inválido, nome inválido ou conversa que não existe: nada muda', () => {
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }] }));
    const antes = readFileSync(file, 'utf8');
    expect(chamar(file, '../../etc', undefined, existe)).toMatchObject({ ok: false, status: 400 });
    expect(chamar(file, B, 'x'.repeat(MAX_NOME + 1), existe)).toMatchObject({ ok: false, status: 400 });
    expect(chamar(file, B, 'a\tb', existe)).toMatchObject({ ok: false, status: 400 });
    expect(chamar(file, NAO_EXISTE, undefined, existe)).toMatchObject({ ok: false, status: 404 });
    expect(readFileSync(file, 'utf8')).toBe(antes);
  });

  it('arquivo fora do formato: recusa e não sobrescreve', () => {
    writeFileSync(file, '{ "sessoes": [ { "id": "nao-e-uuid" } ] }');
    expect(chamar(file, B, undefined, existe)).toMatchObject({ ok: false, status: 409 });
    expect(tirar(file, A)).toMatchObject({ ok: false, status: 409 });
    expect(readFileSync(file, 'utf8')).toBe('{ "sessoes": [ { "id": "nao-e-uuid" } ] }');
  });

  it('tirar: só quem está na lista', () => {
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A, nome: 'A' }, { id: B }] }));
    expect(tirar(file, A.toUpperCase())).toEqual({ ok: true, entry: { id: A, nome: 'A' } });
    expect(readAllowlist(file)).toEqual([{ id: B }]);
    expect(tirar(file, C)).toMatchObject({ ok: false, status: 404 });
    expect(tirar(file, 'x')).toMatchObject({ ok: false, status: 400 });
  });
});

describe('rotas /api/ponte/candidatas, /chamar e /tirar', () => {
  let server: Server;
  let port: number;
  let app: ReturnType<typeof createApp>;
  let file: string;
  let ponte: Ponte;
  const store: StoreLike = {
    getSnapshot: () => [info(A, Date.now()), info(B, Date.now() - 1000, { cwd: 'C:\\b' }), info(C, Date.now() - 5000)],
    getMessages: () => [],
    has: (id) => id === A || id === B || id === C,
  };

  type Resp = { status: number; body: any };
  const call = (path: string, opts: { post?: unknown; headers?: Record<string, string>; sem?: string[] } = {}) =>
    new Promise<Resp>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${port}`, 'x-sala': '1', 'x-sala-token': TOKEN };
      if (opts.post !== undefined) headers['content-type'] = 'application/json';
      Object.assign(headers, opts.headers ?? {});
      for (const h of opts.sem ?? []) delete headers[h];
      const req = request({ host: '127.0.0.1', port, path, method: opts.post === undefined ? 'GET' : 'POST', headers }, (res) => {
        let t = '';
        res.on('data', (c) => (t += c));
        res.on('end', () => {
          let body: any = null;
          try {
            body = JSON.parse(t);
          } catch {
            /* sem corpo */
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      });
      req.on('error', reject);
      req.end(opts.post === undefined ? undefined : JSON.stringify(opts.post));
    });

  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-chamar-rotas-'));
    file = join(dir, 'ponte-sessoes.json');
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }] }));
    ponte = new Ponte();
    server = createServer((req, res) => void app.handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
    // TTL longo de propósito: a rota tem que fazer a lista recarregar na hora
    app = createApp({
      host: '127.0.0.1', port, token: TOKEN, store, ponte, allowlist: new Allowlist(file, 60_000),
      loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, allowlistFile: file,
    });
    ponte.touch(A);
  });
  afterEach(async () => {
    app.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('GET candidatas: só as de fora, só id, título, pasta e atividade', async () => {
    const r = await call('/api/ponte/candidatas');
    expect(r.status).toBe(200);
    expect(r.body.candidatas.map((c: { id: string }) => c.id)).toEqual([B, C]);
    for (const c of r.body.candidatas) for (const k of Object.keys(c)) expect(['id', 'titulo', 'cwd', 'lastActivity']).toContain(k);
    expect(JSON.stringify(r.body)).not.toContain('segredo.ts');
  });

  it('sem token, sem x-sala ou Host de fora: recusado', async () => {
    expect((await call('/api/ponte/candidatas', { sem: ['x-sala-token'] })).status).toBe(401);
    expect((await call('/api/ponte/candidatas', { sem: ['x-sala'] })).status).toBe(403);
    expect((await call('/api/ponte/candidatas', { headers: { host: 'evil.example:80' } })).status).toBe(403);
    expect((await call('/api/ponte/chamar', { post: { sessionId: B }, sem: ['x-sala-token'] })).status).toBe(401);
    expect((await call('/api/ponte/chamar', { post: { sessionId: B }, headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await call('/api/ponte/tirar', { post: { sessionId: A }, headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    expect(readAllowlist(file)).toEqual([{ id: A }]);
  });

  it('chamar: entra na lista, sai das candidatas e a sala mostra quando o mod falar', async () => {
    const r = await call('/api/ponte/chamar', { post: { sessionId: B, nome: 'Pinpad' } });
    expect(r).toEqual({ status: 200, body: { ok: true, id: B, nome: 'Pinpad' } });
    expect(readAllowlist(file)).toEqual([{ id: A }, { id: B, nome: 'Pinpad' }]);
    expect((await call('/api/ponte/candidatas')).body.candidatas.map((c: { id: string }) => c.id)).toEqual([C]);
    // o mod da conversa se apresenta: a lista já recarregou, então é aceito
    expect((await call('/api/ponte/registrar', { post: { sessionId: B } })).status).toBe(200);
    const sala = (await call('/api/sessions')).body as SessionInfo[];
    expect(sala.find((s) => s.id === B)?.ponteNome).toBe('Pinpad');
  });

  it('chamar: recusa id inválido, nome com controle ou longo, e conversa que não existe', async () => {
    expect((await call('/api/ponte/chamar', { post: { sessionId: 'x' } })).status).toBe(400);
    expect((await call('/api/ponte/chamar', { post: { sessionId: B, nome: 'a\u0007' } })).status).toBe(400);
    expect((await call('/api/ponte/chamar', { post: { sessionId: B, nome: 'x'.repeat(MAX_NOME + 1) } })).status).toBe(400);
    expect((await call('/api/ponte/chamar', { post: { sessionId: NAO_EXISTE } })).status).toBe(404);
    expect((await call('/api/ponte/chamar', { post: { sessionId: A } })).status).toBe(409);
    expect(readAllowlist(file)).toEqual([{ id: A }]);
  });

  it('tirar: sai da lista e a sala esconde na hora', async () => {
    expect((await call('/api/sessions')).body.map((s: SessionInfo) => s.id)).toEqual([A]);
    expect((await call('/api/ponte/tirar', { post: { sessionId: A } })).status).toBe(200);
    expect(readAllowlist(file)).toEqual([]);
    expect((await call('/api/sessions')).body).toEqual([]);
    expect((await call('/api/ponte/registrar', { post: { sessionId: A } })).status).toBe(403);
    expect((await call('/api/ponte/tirar', { post: { sessionId: A } })).status).toBe(404);
  });

  it('renomear: troca o apelido, vazio tira, e só para quem está na sala', async () => {
    expect((await call('/api/ponte/renomear', { post: { sessionId: A, nome: ' Pinpad ' } })).body).toEqual({ ok: true, id: A, nome: 'Pinpad' });
    expect(readAllowlist(file)).toEqual([{ id: A, nome: 'Pinpad' }]);
    expect((await call('/api/sessions')).body[0].ponteNome).toBe('Pinpad');
    expect((await call('/api/ponte/renomear', { post: { sessionId: A, nome: '' } })).body).toEqual({ ok: true, id: A });
    expect(readAllowlist(file)).toEqual([{ id: A }]);
    expect((await call('/api/ponte/renomear', { post: { sessionId: B, nome: 'x' } })).status).toBe(404);
    expect((await call('/api/ponte/renomear', { post: { sessionId: A, nome: 'a\tb' } })).status).toBe(400);
    expect((await call('/api/ponte/renomear', { post: { sessionId: A, nome: 'x'.repeat(MAX_NOME + 1) } })).status).toBe(400);
    expect((await call('/api/ponte/renomear', { post: { sessionId: A, nome: 'x' }, sem: ['x-sala'] })).status).toBe(403);
    expect(readAllowlist(file)).toEqual([{ id: A }]);
  });

  it('lista fora do formato: 409 e o arquivo fica como estava', async () => {
    writeFileSync(file, 'não é json');
    expect((await call('/api/ponte/chamar', { post: { sessionId: B } })).status).toBe(409);
    expect((await call('/api/ponte/tirar', { post: { sessionId: A } })).status).toBe(409);
    expect(readFileSync(file, 'utf8')).toBe('não é json');
  });

  it('sem o arquivo configurado: 503 e nada é gravado', async () => {
    app.close();
    app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte, allowlist: new Allowlist(file, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {} });
    expect((await call('/api/ponte/candidatas')).status).toBe(503);
    expect((await call('/api/ponte/chamar', { post: { sessionId: B } })).status).toBe(503);
    expect(existsSync(file)).toBe(true);
    expect(readAllowlist(file)).toEqual([{ id: A }]);
  });
});
