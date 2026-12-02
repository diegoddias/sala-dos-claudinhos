// Anexos pela sala e o seletor de comandos/skills: nomes, tipos, tamanhos, pasta, limpeza e rotas.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { contentMatches, purgeAttachments, safeName, saveAttachment, MAX_FILE_BYTES, KEEP_MS } from '../server/anexos.ts';
import { parseComandos, parseFrontmatter, readUserSkills } from '../server/comandos.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64');

describe('safeName', () => {
  it('limpa o nome e mantém a extensão da lista', () => {
    expect(safeName('foto da praia.PNG')).toBe('foto da praia.png');
    expect(safeName('relatório final.pdf')).toBe('relatorio final.pdf');
    expect(safeName('C:\\Users\\x\\..\\segredo.txt')).toBe('segredo.txt');
    expect(safeName('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(safeName('a<b>c|d?.md')).toBe('a_b_c_d_.md');
    expect(safeName('con.txt')).toBe('_con.txt');
    expect(safeName('x'.repeat(300) + '.json')!.length).toBeLessThanOrEqual(120);
  });

  it('recusa extensão fora da lista, sem nome ou só ponto', () => {
    for (const bad of ['virus.exe', 'script.ps1', 'run.sh', 'app.bat', '.env', 'prod.env', '.env.local', '.png', 'semextensao', '', '...', 42, null]) {
      expect(safeName(bad), String(bad)).toBeNull();
    }
  });
});

describe('contentMatches', () => {
  it('confere imagem, pdf e zip pelos primeiros bytes e texto como UTF-8', () => {
    expect(contentMatches('png', PNG)).toBe(true);
    expect(contentMatches('png', Buffer.from('%PDF-1.7'))).toBe(false);
    expect(contentMatches('jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(contentMatches('gif', Buffer.from('GIF89a...'))).toBe(true);
    expect(contentMatches('webp', Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe(true);
    expect(contentMatches('pdf', Buffer.from('%PDF-1.7\n'))).toBe(true);
    expect(contentMatches('zip', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]))).toBe(true);
    expect(contentMatches('txt', Buffer.from('olá, mundo'))).toBe(true);
    expect(contentMatches('txt', Buffer.from([0x4d, 0x5a, 0x00, 0x90]))).toBe(false); // binário
    expect(contentMatches('md', Buffer.from([0xc3, 0x28]))).toBe(false); // UTF-8 inválido
  });
});

describe('saveAttachment e purgeAttachments', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sala-anexos-'));
  });

  it('grava em <dir>/<sessão>/<uuid>-<nome> e devolve o caminho', () => {
    const r = saveAttachment(dir, 'AAAAAAAA-1111-4111-8111-111111111111', 'Foto.png', 'image/png', b64(PNG));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.anexo.caminho.startsWith(join(dir, 'aaaaaaaa-1111-4111-8111-111111111111') + sep)).toBe(true);
    expect(r.anexo.caminho.endsWith(`${r.anexo.id}-Foto.png`)).toBe(true);
    expect(readFileSync(r.anexo.caminho)).toEqual(PNG);
    expect(r.anexo).toMatchObject({ nome: 'Foto.png', tamanho: PNG.length, tipo: 'image/png' });
  });

  it('recusa tipo que não bate, conteúdo que não bate, base64 ruim e arquivo grande', () => {
    const sid = 'aaaaaaaa-1111-4111-8111-111111111111';
    expect(saveAttachment(dir, sid, 'a.png', 'application/pdf', b64(PNG))).toMatchObject({ ok: false, status: 415 });
    expect(saveAttachment(dir, sid, 'a.png', 'image/png', b64('não é png'))).toMatchObject({ ok: false, status: 415 });
    expect(saveAttachment(dir, sid, 'a.png', 'image/png', '%%%')).toMatchObject({ ok: false, status: 400 });
    expect(saveAttachment(dir, sid, 'a.exe', '', b64('MZ'))).toMatchObject({ ok: false, status: 400 });
    const big = Buffer.alloc(MAX_FILE_BYTES + 1, 0x61);
    expect(saveAttachment(dir, sid, 'a.txt', 'text/plain', b64(big))).toMatchObject({ ok: false, status: 413 });
    expect(existsSync(join(dir, sid))).toBe(false);
  });

  it('aceita texto com o tipo vazio ou genérico que alguns navegadores mandam', () => {
    const sid = 'aaaaaaaa-1111-4111-8111-111111111111';
    expect(saveAttachment(dir, sid, 'notas.md', '', b64('# oi')).ok).toBe(true);
    expect(saveAttachment(dir, sid, 'app.log', 'text/x-log', b64('linha')).ok).toBe(true);
    expect(saveAttachment(dir, sid, 'pacote.zip', 'application/x-zip-compressed', b64(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).ok).toBe(true);
  });

  it('apaga o que tem mais de 7 dias e a pasta que esvaziar', () => {
    const old = join(dir, 's1');
    const fresh = join(dir, 's2');
    mkdirSync(old);
    mkdirSync(fresh);
    writeFileSync(join(old, 'a.txt'), 'x');
    writeFileSync(join(fresh, 'b.txt'), 'y');
    const past = (Date.now() - KEEP_MS - 60_000) / 1000;
    utimesSync(join(old, 'a.txt'), past, past);
    expect(purgeAttachments(dir)).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(readdirSync(fresh)).toEqual(['b.txt']);
    expect(purgeAttachments(join(dir, 'nao-existe'))).toBe(0);
  });
});

describe('comandos', () => {
  it('parseComandos aceita só o formato do mod', () => {
    expect(parseComandos([{ name: 'revisar', description: 'r', source: 'user' }, { name: 'plug:x', description: '', source: 'plugin' }])).toHaveLength(2);
    for (const bad of [null, {}, [{ name: '/x', description: '', source: 'user' }], [{ name: 'x', description: 1, source: 'user' }], [{ name: 'x', description: '', source: 'builtin' }]]) {
      expect(parseComandos(bad)).toBeNull();
    }
  });

  it('lê name e description do SKILL.md, inclusive em bloco', () => {
    expect(parseFrontmatter('---\nname: graphify\ndescription: "Grafo de tudo"\n---\ncorpo')).toEqual({ name: 'graphify', description: 'Grafo de tudo' });
    expect(parseFrontmatter('---\nname: x\ndescription: >\n  linha um\n  linha dois\n---\n')).toEqual({ name: 'x', description: 'linha um linha dois' });
    expect(parseFrontmatter('sem cabeçalho')).toEqual({});
  });

  it('readUserSkills lista as pastas com SKILL.md e ignora o resto', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-skills-'));
    mkdirSync(join(dir, 'boa'));
    writeFileSync(join(dir, 'boa', 'SKILL.md'), '---\nname: boa\ndescription: Faz algo\n---\n');
    mkdirSync(join(dir, 'sem-arquivo'));
    writeFileSync(join(dir, 'solto.md'), 'x');
    expect(readUserSkills(dir)).toEqual([{ name: 'boa', description: 'Faz algo', source: 'disco' }]);
    expect(readUserSkills(join(dir, 'nada'))).toEqual([]);
  });
});

// ---- rotas ----

const TOKEN = 'd'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-2222-4222-8222-222222222222'; // na lista, mod nunca falou (conversa parada)
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora da lista

function info(id: string): SessionInfo {
  return { id, projectSlug: 'p', title: 't', titleSource: 'custom-title', state: 'PARADO', stateReason: '', lastActivity: 1, subagents: [], archived: false, costume: 'gorro', filesTouched: [] };
}
const store: StoreLike = { getSnapshot: () => [info(A), info(B), info(C)], getMessages: () => [], has: (id) => [A, B, C].includes(id) };

let server: Server;
let port: number;
let app: ReturnType<typeof createApp>;
let anexosDir: string;

async function http(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-sala': '1', 'x-sala-token': TOKEN }) {
  const h = { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) };
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sala-rotas-'));
  anexosDir = join(dir, 'anexos');
  const file = join(dir, 'ponte-sessoes.json');
  writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }, { id: B }] }));
  server = createServer((req, res) => void app.handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  app = createApp({
    host: '127.0.0.1',
    port,
    token: TOKEN,
    store,
    ponte: new Ponte(),
    allowlist: new Allowlist(file, 0),
    loadConfig: () => DEFAULT_CONFIG,
    saveConfig: () => {},
    anexosDir,
    userSkills: () => [{ name: 'do-disco', description: 'd', source: 'disco' }],
  });
  await http('POST', '/api/ponte/registrar', { sessionId: A });
});

afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('rotas de anexo', () => {
  it('anexo sobe, entra na resposta pelo id e o mod recebe o caminho', async () => {
    const up = await http('POST', '/api/ponte/anexo', { sessionId: A, nome: 'tela.png', tipo: 'image/png', base64: b64(PNG) });
    expect(up.status).toBe(200);
    expect(up.body.caminho).toBeUndefined(); // a sala não precisa do caminho
    const sent = await http('POST', '/api/ponte/enviar', { sessionId: A, text: '', anexos: [up.body.id] });
    expect(sent.status).toBe(200);
    const fila = await http('GET', `/api/ponte/respostas?sessionId=${A}`);
    const r = fila.body.respostas[0];
    expect(r.text).toBe('');
    expect(r.anexos[0].nome).toBe('tela.png');
    expect(r.anexos[0].caminho).toBe(join(anexosDir, A, `${up.body.id}-tela.png`));
    // o mesmo anexo não serve para outra resposta
    expect((await http('POST', '/api/ponte/enviar', { sessionId: A, text: 'de novo', anexos: [up.body.id] })).status).toBe(400);
  });

  it('só sessão da lista (mesmo parada), com token; nada de anexo de sessão fora da lista', async () => {
    const body = { nome: 'a.txt', tipo: 'text/plain', base64: b64('oi') };
    expect((await http('POST', '/api/ponte/anexo', { sessionId: B, ...body })).status).toBe(200);
    expect((await http('POST', '/api/ponte/anexo', { sessionId: C, ...body })).status).toBe(404);
    expect((await http('GET', `/api/ponte/anexo-arquivo?sessionId=${C}&id=55555555-5555-4555-8555-555555555555`)).status).toBe(404);
    expect((await http('POST', '/api/ponte/anexo', { sessionId: A, ...body }, { 'x-sala': '1' })).status).toBe(401);
    expect((await http('POST', '/api/ponte/anexo', { sessionId: A, ...body }, { 'x-sala': '1', 'x-sala-token': TOKEN, origin: 'https://mal.example' })).status).toBe(403);
    expect((await http('POST', '/api/ponte/enviar', { sessionId: A, text: 'x', anexos: ['55555555-5555-4555-8555-555555555555'] })).status).toBe(400);
  });

  it('no máximo 5 anexos por resposta', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await http('POST', '/api/ponte/anexo', { sessionId: A, nome: `n${i}.txt`, tipo: 'text/plain', base64: b64('x') })).body.id);
    expect((await http('POST', '/api/ponte/enviar', { sessionId: A, text: 'x', anexos: ids })).status).toBe(400);
    expect((await http('POST', '/api/ponte/enviar', { sessionId: A, text: 'x', anexos: ids.slice(0, 5) })).status).toBe(200);
  });

  it('não registra o conteúdo nem o nome do arquivo', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spyLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    await http('POST', '/api/ponte/anexo', { sessionId: A, nome: 'segredo-abc.txt', tipo: 'text/plain', base64: b64('conteudo-xyz') });
    await http('POST', '/api/ponte/anexo', { sessionId: A, nome: 'segredo-abc.png', tipo: 'image/png', base64: b64('conteudo-xyz') });
    const all = [...spy.mock.calls, ...spyLog.mock.calls].flat().join(' ');
    expect(all).not.toContain('segredo-abc');
    expect(all).not.toContain('conteudo-xyz');
    spy.mockRestore();
    spyLog.mockRestore();
  });

  it('a página libera blob: para as miniaturas', async () => {
    // sem dist a página dá 503; a política fica no código servido com o index
    const src = readFileSync(join(__dirname, '..', 'server', 'app.ts'), 'utf8');
    expect(src).toContain("img-src 'self' data: blob:;");
  });
});

describe('rotas de comandos', () => {
  it('o mod manda a lista da sessão; antes disso a sala vê as skills do disco', async () => {
    expect((await http('GET', `/api/ponte/comandos?sessionId=${A}`)).body).toEqual({ fonte: 'disco', comandos: [{ name: 'do-disco', description: 'd', source: 'disco' }] });
    const comandos = [{ name: 'revisar', description: 'Revisa', source: 'user' }];
    expect((await http('POST', '/api/ponte/comandos', { sessionId: A, comandos })).status).toBe(200);
    expect((await http('GET', `/api/ponte/comandos?sessionId=${A}`)).body).toEqual({ fonte: 'sessao', comandos });
  });

  it('mod fora da lista leva 403; sala vê os comandos de sessão da lista parada e leva 404 fora da lista', async () => {
    expect((await http('POST', '/api/ponte/comandos', { sessionId: C, comandos: [] })).status).toBe(403);
    expect((await http('GET', `/api/ponte/comandos?sessionId=${B}`)).body).toEqual({ fonte: 'disco', comandos: [{ name: 'do-disco', description: 'd', source: 'disco' }] });
    expect((await http('GET', `/api/ponte/comandos?sessionId=${C}`)).status).toBe(404);
  });
});
