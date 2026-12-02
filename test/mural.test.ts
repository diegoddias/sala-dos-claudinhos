// Mural de recados (servidor): validação e gravação dos bilhetes, e as rotas /api/ponte/mural* com a mesma
// segurança das outras escritas (Host, Origin, x-sala, token). "Entregar para" vai pela rota de envio do
// crachá e só depois é marcado; a marca confere a resposta na fila. E os commits do dia (a plantinha).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { MAX_BILHETE, MAX_BILHETES, Mural, lerMural, validarBilhete } from '../server/mural.ts';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { anotarLinha, numerosDoDia, type Acumulado } from '../server/dia.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';

const TOKEN = 'm'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; // na lista
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora da lista

describe('bilhete: validação', () => {
  it('texto de 1 a 280 caracteres, sem os espaços das pontas', () => {
    expect(validarBilhete('  oi  ')).toEqual({ ok: true, texto: 'oi' });
    expect(validarBilhete('linha 1\r\nlinha 2')).toEqual({ ok: true, texto: 'linha 1\nlinha 2' });
    expect(validarBilhete('x'.repeat(MAX_BILHETE)).ok).toBe(true);
    expect(validarBilhete('😀'.repeat(MAX_BILHETE)).ok).toBe(true);
    expect(validarBilhete('x'.repeat(MAX_BILHETE + 1)).ok).toBe(false);
    expect(validarBilhete('   ').ok).toBe(false);
    expect(validarBilhete(42).ok).toBe(false);
  });

  it('caractere de controle ou de virar o texto: recusado, não limpo', () => {
    for (const c of ['\u0000', '\u0007', '\t', '\u001b[31m', '\u007f', '\u0085', '‮', '⁦']) {
      expect(validarBilhete(`oi ${c} tchau`).ok, JSON.stringify(c)).toBe(false);
    }
  });
});

describe('mural: gravação', () => {
  it('grava de forma atômica e relê do disco; tirar some do arquivo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-mural-'));
    const f = join(dir, 'sub', 'mural-1.json');
    const m = new Mural(f, () => 1000);
    const r = m.pregar('Comprar café', 3);
    expect(r.ok).toBe(true);
    expect(existsSync(f)).toBe(true);
    expect(readdirSync(join(dir, 'sub')).filter((x) => x.endsWith('.tmp'))).toEqual([]);
    const de_novo = new Mural(f);
    expect(de_novo.lista()).toEqual([{ id: (r as { bilhete: { id: string } }).bilhete.id, texto: 'Comprar café', cor: 3, criadoEm: 1000 }]);
    expect(de_novo.tirar(de_novo.lista()[0].id)).toBe(true);
    expect(new Mural(f).lista()).toEqual([]);
  });

  it('arquivo estragado ou fora do formato: mural vazio; itens inválidos saem', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-mural-'));
    const f = join(dir, 'mural.json');
    writeFileSync(f, '{não é json');
    expect(new Mural(f).lista()).toEqual([]);
    const bom = { id: '11111111-2222-4333-8444-555555555555', texto: 'ok', cor: 0, criadoEm: 1 };
    expect(lerMural({ versao: 1, bilhetes: [bom, { ...bom, id: 'x' }, { ...bom, id: '11111111-2222-4333-8444-666666666666', texto: 'a\u0007' }, bom] })).toEqual([bom]);
    expect(lerMural({ versao: 2, bilhetes: [bom] })).toEqual([]);
  });

  it(`guarda no máximo ${MAX_BILHETES}: o mais velho sai`, () => {
    const m = new Mural();
    for (let i = 0; i < MAX_BILHETES + 3; i++) m.pregar(`b${i}`, 0);
    expect(m.lista().length).toBe(MAX_BILHETES);
    expect(m.lista()[0].texto).toBe('b3');
  });

  it('cor fora da paleta é recusada', () => {
    const m = new Mural();
    expect(m.pregar('oi', 9).ok).toBe(false);
    expect(m.pregar('oi', 1.5).ok).toBe(false);
    expect(m.pregar('oi', undefined).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------

const info = (id: string): SessionInfo => ({
  id, projectSlug: 'p', title: `titulo ${id.slice(0, 4)}`, titleSource: 'id', state: 'PARADO', stateReason: '', lastActivity: 1, subagents: [], archived: false, costume: 'gorro', filesTouched: [],
});
const store: StoreLike = { getSnapshot: () => [info(A), info(C)], getMessages: () => [], has: (id) => id === A || id === C };

let server: Server;
let port: number;
let app: ReturnType<typeof createApp>;
let muralFile: string;

type Opts = { method?: string; body?: unknown; headers?: Record<string, string | undefined> };
const http = (path: string, o: Opts = {}) =>
  new Promise<{ status: number; body: any }>((resolve, reject) => {
    const base: Record<string, string | undefined> = {
      host: `127.0.0.1:${port}`, 'x-sala': '1', 'x-sala-token': TOKEN, 'content-type': 'application/json', ...o.headers,
    };
    const headers = Object.fromEntries(Object.entries(base).filter(([, v]) => v !== undefined)) as Record<string, string>;
    const req = request({ host: '127.0.0.1', port, path, method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers }, (res) => {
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
    req.end(o.body === undefined ? undefined : JSON.stringify(o.body));
  });

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sala-mural-rotas-'));
  const lista = join(dir, 'ponte-sessoes.json');
  writeFileSync(lista, JSON.stringify({ sessoes: [{ id: A, nome: 'Pinpad' }] }));
  muralFile = join(dir, 'mural-teste.json');
  const ponte = new Ponte();
  server = createServer((req, res) => void app.handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  app = createApp({
    host: '127.0.0.1', port, token: TOKEN, store, ponte, allowlist: new Allowlist(lista, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {},
    mural: new Mural(muralFile),
  });
  ponte.touch(A);
});
afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('rotas do mural', () => {
  it('pregar, listar e tirar; o bilhete vai para o arquivo', async () => {
    const r = await http('/api/ponte/mural/pregar', { body: { texto: 'Reunião às 15h', cor: 2 } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ texto: 'Reunião às 15h', cor: 2 });
    expect((await http('/api/ponte/mural')).body.bilhetes.map((b: { id: string }) => b.id)).toEqual([r.body.id]);
    expect(JSON.parse(readFileSync(muralFile, 'utf8')).bilhetes[0].texto).toBe('Reunião às 15h');
    expect((await http('/api/ponte/mural/tirar', { body: { id: r.body.id } })).status).toBe(200);
    expect((await http('/api/ponte/mural/tirar', { body: { id: r.body.id } })).status).toBe(404);
    expect((await http('/api/ponte/mural')).body.bilhetes).toEqual([]);
  });

  it('bilhete com caractere de controle ou longo demais: 400, nada gravado', async () => {
    expect((await http('/api/ponte/mural/pregar', { body: { texto: 'oi\u0007' } })).status).toBe(400);
    expect((await http('/api/ponte/mural/pregar', { body: { texto: 'x'.repeat(MAX_BILHETE + 1) } })).status).toBe(400);
    expect((await http('/api/ponte/mural/pregar', { body: { texto: '' } })).status).toBe(400);
    expect(existsSync(muralFile)).toBe(false);
  });

  it('a mesma segurança das outras escritas: token, x-sala, Host e Origin', async () => {
    const corpo = { texto: 'oi' };
    expect((await http('/api/ponte/mural/pregar', { body: corpo, headers: { 'x-sala-token': undefined } })).status).toBe(401);
    expect((await http('/api/ponte/mural/pregar', { body: corpo, headers: { 'x-sala-token': 'z'.repeat(64) } })).status).toBe(401);
    expect((await http('/api/ponte/mural/pregar', { body: corpo, headers: { 'x-sala': undefined } })).status).toBe(403);
    expect((await http('/api/ponte/mural/pregar', { body: corpo, headers: { host: 'evil.example:80' } })).status).toBe(403);
    expect((await http('/api/ponte/mural/pregar', { body: corpo, headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await http('/api/ponte/mural/pregar', { body: corpo, headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    // até ler pede o token (é rota da ponte)
    expect((await http('/api/ponte/mural', { headers: { 'x-sala-token': undefined } })).status).toBe(401);
    expect(existsSync(muralFile)).toBe(false);
  });

  it('entregar: o texto vai por /api/ponte/enviar (como o crachá) e depois o bilhete é marcado com o nome', async () => {
    const b = (await http('/api/ponte/mural/pregar', { body: { texto: 'Olha o PR' } })).body;
    const env = await http('/api/ponte/enviar', { body: { sessionId: A, text: b.texto } });
    expect(env.status).toBe(200);
    const r = await http('/api/ponte/mural/entregue', { body: { id: b.id, sessionId: A, replyId: env.body.id } });
    expect(r.status).toBe(200);
    expect(r.body.entregue).toMatchObject({ sessionId: A, nome: 'Pinpad', replyId: env.body.id });
    // a resposta está na fila da conversa, como qualquer outra
    const estado = await http(`/api/ponte/estado?sessionId=${A}`);
    expect(estado.body.respostas.map((x: { text: string }) => x.text)).toEqual(['Olha o PR']);
    // uma vez só
    expect((await http('/api/ponte/mural/entregue', { body: { id: b.id, sessionId: A, replyId: env.body.id } })).status).toBe(409);
  });

  it('entregar sem ter enviado (ou com outro texto, ou para conversa fora da lista): recusado', async () => {
    const b = (await http('/api/ponte/mural/pregar', { body: { texto: 'Olha o PR' } })).body;
    expect((await http('/api/ponte/mural/entregue', { body: { id: b.id, sessionId: A, replyId: 'inventado' } })).status).toBe(409);
    const outro = await http('/api/ponte/enviar', { body: { sessionId: A, text: 'outra coisa' } });
    expect((await http('/api/ponte/mural/entregue', { body: { id: b.id, sessionId: A, replyId: outro.body.id } })).status).toBe(409);
    // fora da lista: o próprio envio já é recusado, e a marca também
    expect((await http('/api/ponte/enviar', { body: { sessionId: C, text: b.texto } })).status).toBe(404);
    expect((await http('/api/ponte/mural/entregue', { body: { id: b.id, sessionId: C, replyId: outro.body.id } })).status).toBe(404);
    expect((await http('/api/ponte/mural/entregue', { body: { id: b.id, sessionId: '../x', replyId: outro.body.id } })).status).toBe(404);
    expect((await http('/api/ponte/mural')).body.bilhetes[0].entregue).toBeUndefined();
  });

  it('sem mural ligado: 503', async () => {
    app.close();
    app = createApp({
      host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(join(tmpdir(), 'nada.json'), 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {},
    });
    expect((await http('/api/ponte/mural')).status).toBe(503);
  });
});

describe('commits do dia (a plantinha)', () => {
  const linha = (ts: string, id: string, command: string) => ({ type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
  const resultado = (ts: string, id: string, is_error = false, content = 'ok') => ({
    type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] },
  });

  it('git commit e git push que deram certo contam; erro e outros comandos não', () => {
    const m = new Map<string, Acumulado>();
    for (const l of [
      linha('2026-12-01T15:00:00Z', 't1', 'git commit -m "x"'),
      resultado('2026-12-01T15:00:02Z', 't1'),
      linha('2026-12-01T15:01:00Z', 't2', 'git push'),
      resultado('2026-12-01T15:01:05Z', 't2'),
      linha('2026-12-01T15:02:00Z', 't3', 'git commit -m "y"'),
      resultado('2026-12-01T15:02:01Z', 't3', true, 'nothing to commit'),
      linha('2026-12-01T15:03:00Z', 't4', 'npm test'),
      resultado('2026-12-01T15:03:30Z', 't4'),
    ]) anotarLinha(l, m, 'America/Sao_Paulo');
    const n = numerosDoDia([m.get('2026-12-01')!]);
    expect(n.commits).toBe(2);
    expect(n.ultimoEm).toBe(Date.parse('2026-12-01T15:03:30Z'));
    // sem commits, o campo nem vem
    expect(numerosDoDia([]).commits).toBeUndefined();
  });
});
