// Tipos novos de anexo (office, áudio, vídeo, código, svg), bytes do começo, o ciclo depois de
// entregue (lido pelo Claude, não lido, arquivos produzidos), abrir/baixar pela sala com segurança,
// a escolha de modelo e agente, e a medida do plano.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { arquivoDoAnexo, contentMatches, safeName, saveAttachment, MAX_FILE_BYTES, MAX_MEDIA_BYTES } from '../server/anexos.ts';
import { cicloDosAnexos, ultimoModelo } from '../server/ciclo.ts';
import { parseAgentes, parseEscolha, parseModeloDaSessao, readUserAgents } from '../server/escolha.ts';
import { parseMedida } from '../server/medida.ts';
import { parseLines, type Entry } from '../server/transcript.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';
import { dicaDe, EXTENSOES } from '../shared/anexos-tipos.ts';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const SID = 'aaaaaaaa-1111-4111-8111-111111111111';

/** Um zip mínimo de Office: só os nomes das entradas importam para a conferência. */
function office(folder: string): Buffer {
  return Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from(`[Content_Types].xml`), Buffer.alloc(4), Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from(`${folder}document.xml`)]);
}
const ftyp = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from(`ftyp${brand}`), Buffer.alloc(16)]);

describe('tipos novos e bytes do começo', () => {
  it('aceita office, áudio, vídeo, código, svg, bmp e heic pelo nome; nunca .env nem executável', () => {
    for (const ok of ['a.docx', 'a.xlsx', 'a.pptx', 'a.mp3', 'a.m4a', 'a.wav', 'a.mp4', 'a.webm', 'a.ts', 'a.py', 'a.sql', 'a.yaml', 'a.html', 'a.css', 'a.svg', 'a.bmp', 'a.heic']) {
      expect(safeName(ok), ok).toBe(ok);
    }
    for (const bad of ['.env', 'prod.env', '.env.local', 'x.exe', 'x.ps1', 'x.bat', 'x.sh', 'x.dll']) expect(safeName(bad), bad).toBeNull();
    expect(EXTENSOES).not.toContain('env');
  });

  it('confere o conteúdo de cada tipo e recusa o disfarçado', () => {
    expect(contentMatches('docx', office('word/'))).toBe(true);
    expect(contentMatches('xlsx', office('xl/'))).toBe(true);
    expect(contentMatches('pptx', office('ppt/'))).toBe(true);
    expect(contentMatches('docx', office('xl/'))).toBe(false); // planilha com nome de documento
    expect(contentMatches('docx', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toBe(false); // zip qualquer
    expect(contentMatches('mp3', Buffer.from('ID3\x04\0\0'))).toBe(true);
    expect(contentMatches('mp3', Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toBe(true);
    expect(contentMatches('mp3', Buffer.from('MZ\x90\0'))).toBe(false);
    expect(contentMatches('wav', Buffer.from('RIFF\0\0\0\0WAVEfmt '))).toBe(true);
    expect(contentMatches('wav', Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe(false);
    expect(contentMatches('mp4', ftyp('isom'))).toBe(true);
    expect(contentMatches('m4a', ftyp('M4A '))).toBe(true);
    expect(contentMatches('mp4', ftyp('heic'))).toBe(false);
    expect(contentMatches('heic', ftyp('heic'))).toBe(true);
    expect(contentMatches('heic', ftyp('isom'))).toBe(false);
    expect(contentMatches('webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f]))).toBe(true);
    expect(contentMatches('bmp', Buffer.concat([Buffer.from('BM'), Buffer.alloc(40)]))).toBe(true);
    expect(contentMatches('svg', Buffer.from('<?xml version="1.0"?><svg xmlns="x"></svg>'))).toBe(true);
    expect(contentMatches('svg', Buffer.from('só texto'))).toBe(false);
    expect(contentMatches('py', Buffer.from('print("olá")\n'))).toBe(true);
    expect(contentMatches('ts', Buffer.from([0x4d, 0x5a, 0x00]))).toBe(false);
  });

  it('vídeo e áudio vão até 25 MB; o resto continua em 10 MB', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-tetos-'));
    const video = Buffer.concat([ftyp('isom'), Buffer.alloc(MAX_FILE_BYTES + 10)]);
    expect(saveAttachment(dir, SID, 'v.mp4', 'video/mp4', b64(video)).ok).toBe(true);
    const enorme = Buffer.concat([ftyp('isom'), Buffer.alloc(MAX_MEDIA_BYTES)]);
    expect(saveAttachment(dir, SID, 'v.mp4', 'video/mp4', b64(enorme))).toMatchObject({ ok: false, status: 413 });
    const texto = Buffer.alloc(MAX_FILE_BYTES + 10, 0x61);
    expect(saveAttachment(dir, SID, 'a.ts', 'text/plain', b64(texto))).toMatchObject({ ok: false, status: 413, erro: 'arquivo maior que 10 MB' });
  });

  it('aceita o tipo que o Windows manda para office e código', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-mime-'));
    expect(saveAttachment(dir, SID, 'r.docx', 'application/octet-stream', b64(office('word/'))).ok).toBe(true);
    expect(saveAttachment(dir, SID, 'r.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', b64(office('word/'))).ok).toBe(true);
    expect(saveAttachment(dir, SID, 'a.py', 'text/x-python', b64('x = 1')).ok).toBe(true);
    expect(saveAttachment(dir, SID, 'a.ts', 'video/mp2t', b64('const x = 1'))).toMatchObject({ ok: false, status: 415 });
    expect(saveAttachment(dir, SID, 's.wav', 'audio/x-wav', b64('RIFF\0\0\0\0WAVEfmt ')).ok).toBe(true);
  });

  it('cada família tem uma dica do que o Claude faz com ela', () => {
    expect(dicaDe('a.docx')).toContain('skills de documento');
    expect(dicaDe('a.mp3')).toContain('não ouve');
    expect(dicaDe('a.mp4')).toContain('não assiste');
    expect(dicaDe('a.svg')).toContain('texto');
    for (const e of EXTENSOES) expect(dicaDe(`x.${e}`), e).toBeTruthy();
  });
});

// ---- ciclo do anexo no transcript ----

const T0 = Date.parse('2026-11-30T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const CAMINHO = `C:\\Users\\x\\.sala-dos-claudinhos\\anexos\\${SID}\\11111111-2222-4333-8444-555555555555-planilha.xlsx`;

function tx(lines: object[]): Entry[] {
  return parseLines(lines.map((l) => JSON.stringify(l)));
}
const user = (ms: number, text: string) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: text } });
const tool = (ms: number, name: string, input: object, id = `t${ms}`) => ({
  type: 'assistant',
  timestamp: iso(ms),
  message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' },
});
const fim = (ms: number, model = 'claude-opus-5-5') => ({
  type: 'assistant',
  timestamp: iso(ms),
  message: { role: 'assistant', model, content: [{ type: 'text', text: 'pronto' }], stop_reason: 'end_turn' },
});

describe('ciclo do anexo', () => {
  it('enviado antes da entrega; entregue enquanto a vez corre', () => {
    expect(cicloDosAnexos([], [{ caminho: CAMINHO }], undefined)).toEqual([{ estado: 'enviado', produzidos: [] }]);
    const e = tx([user(T0, `olha\n- ${CAMINHO}`), tool(T0 + 1000, 'Bash', { command: 'ls' })]);
    expect(cicloDosAnexos(e, [{ caminho: CAMINHO }], T0)[0]).toEqual({ estado: 'entregue', produzidos: [] });
  });

  it('lido pelo Claude: a ferramenta que citou o arquivo, com a hora, e os arquivos escritos na mesma vez', () => {
    const e = tx([
      user(T0, `olha\n- ${CAMINHO}`),
      tool(T0 + 2000, 'Skill', { skill: 'xlsx', args: `ler ${CAMINHO.replace(/\\/g, '/')}` }),
      tool(T0 + 3000, 'Write', { file_path: 'C:\\repo\\resumo.md', content: 'x' }),
      tool(T0 + 4000, 'Edit', { file_path: 'C:\\repo\\a.ts', old_string: 'a', new_string: 'b' }),
      fim(T0 + 5000),
      user(T0 + 9000, 'outra coisa'),
      tool(T0 + 10000, 'Write', { file_path: 'C:\\repo\\depois.md', content: 'x' }),
    ]);
    expect(cicloDosAnexos(e, [{ caminho: CAMINHO }], T0)[0]).toEqual({
      estado: 'lido',
      lidoEm: T0 + 2000,
      ferramenta: 'Skill xlsx',
      produzidos: ['C:\\repo\\resumo.md', 'C:\\repo\\a.ts'],
    });
  });

  it('Read com barras normais e caixa diferente também conta', () => {
    const e = tx([tool(T0 + 1000, 'Read', { file_path: CAMINHO.replace(/\\/g, '/').toUpperCase() })]);
    expect(cicloDosAnexos(e, [{ caminho: CAMINHO }], T0)[0]).toMatchObject({ estado: 'lido', ferramenta: 'Read' });
  });

  it('não lido: a vez acabou sem ninguém citar o arquivo; lido depois vira lido', () => {
    const base = [user(T0, `olha\n- ${CAMINHO}`), tool(T0 + 1000, 'Read', { file_path: 'C:\\outro.txt' }), fim(T0 + 2000)];
    expect(cicloDosAnexos(tx(base), [{ caminho: CAMINHO }], T0)[0]).toEqual({ estado: 'nao-lido', produzidos: [] });
    const depois = tx([...base, user(T0 + 5000, 'lê o anexo'), tool(T0 + 6000, 'Bash', { command: `python -c "..." "${CAMINHO}"` })]);
    expect(cicloDosAnexos(depois, [{ caminho: CAMINHO }], T0)[0]).toMatchObject({ estado: 'lido', ferramenta: 'Bash', lidoEm: T0 + 6000 });
  });

  it('referência de antes da entrega não conta, e outro anexo com nome parecido também não', () => {
    const outro = CAMINHO.replace('11111111-2222', '99999999-2222');
    const e = tx([tool(T0 - 60_000, 'Read', { file_path: CAMINHO }), tool(T0 + 1000, 'Read', { file_path: outro }), fim(T0 + 2000)]);
    expect(cicloDosAnexos(e, [{ caminho: CAMINHO }], T0)[0]!.estado).toBe('nao-lido');
  });

  it('modelo atual: o da última resposta, sem as sintéticas', () => {
    expect(ultimoModelo(tx([fim(T0, 'claude-sonnet-5-5'), fim(T0 + 1, 'claude-opus-5-5'), fim(T0 + 2, '<synthetic>')]))).toBe('claude-opus-5-5');
    expect(ultimoModelo([])).toBeUndefined();
  });
});

// ---- escolha, agentes e medida ----

describe('escolha de modelo e agente', () => {
  it('aceita modelo, esforço, fixar e agente; recusa o resto', () => {
    expect(parseEscolha(undefined)).toBeUndefined();
    expect(parseEscolha({})).toBeUndefined();
    expect(parseEscolha({ modelo: 'opus', esforco: 'high' })).toEqual({ modelo: 'opus', esforco: 'high' });
    expect(parseEscolha({ modelo: 'padrao' })).toBeUndefined(); // padrão numa resposta só = nada
    expect(parseEscolha({ modelo: 'padrao', fixar: true })).toEqual({ modelo: 'padrao', fixar: true });
    expect(parseEscolha({ agente: 'Explore' })).toEqual({ agente: 'Explore' });
    expect(parseEscolha({ agente: 'plugin:revisor' })).toEqual({ agente: 'plugin:revisor' });
    for (const bad of [{ modelo: 'gpt' }, { esforco: 'ultra' }, { fixar: 'sim' }, { agente: 'a b; rm -rf' }, { outro: 1 }, [], 'opus']) {
      expect(parseEscolha(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('o que o mod diz do modelo da sessão', () => {
    expect(parseModeloDaSessao('claude-opus-5-5', 'haiku', 'low')).toEqual({ atual: 'claude-opus-5-5', fixo: 'haiku', esforcoFixo: 'low' });
    expect(parseModeloDaSessao('claude-opus-5-5', '', '')).toEqual({ atual: 'claude-opus-5-5' });
    expect(parseModeloDaSessao(null, null, null)).toBeUndefined();
    expect(parseModeloDaSessao('<script>', 'x', 'y')).toEqual({});
  });

  it('lista de agentes do mod e do disco', () => {
    expect(parseAgentes([{ name: 'Explore', description: 'Busca', source: 'built-in' }])).toEqual([{ name: 'Explore', description: 'Busca', source: 'built-in' }]);
    expect(parseAgentes([{ name: 'x y', description: '', source: 'a' }])).toBeNull();
    expect(parseAgentes('x')).toBeNull();
    const dir = mkdtempSync(join(tmpdir(), 'sala-agentes-'));
    writeFileSync(join(dir, 'revisor.md'), '---\nname: revisor\ndescription: Revisa o diff\n---\nprompt');
    writeFileSync(join(dir, 'sem-cabecalho.md'), 'prompt');
    writeFileSync(join(dir, 'nota.txt'), 'x');
    expect(readUserAgents(dir)).toEqual([
      { name: 'revisor', description: 'Revisa o diff', source: 'disco' },
      { name: 'sem-cabecalho', description: '', source: 'disco' },
    ]);
    expect(readUserAgents(join(dir, 'nada'))).toEqual([]);
  });
});

const MEDIDA = {
  rateLimits: [
    { kind: 'five_hour', percentUsed: 23.5, resetsAt: '2026-11-30T17:00:00.000Z' },
    { kind: 'seven_day', percentUsed: 61, resetsAt: '2026-12-04T09:00:00Z' },
  ],
  context: { used: 84_000, total: 200_000, pct: 42 },
  model: 'claude-opus-5-5',
  cost: { usd: 3.21 },
  measuredAt: T0,
  agentes: [{ agentId: 'a1b2', descricao: 'Revisar', tipo: 'Explore', model: 'claude-opus-5-5', used: 50_000, total: 200_000, measuredAt: T0 }],
};

describe('medida do plano', () => {
  it('confere o formato e calcula o pct do subagente', () => {
    const m = parseMedida(MEDIDA as never)!;
    expect(m.rateLimits).toEqual(MEDIDA.rateLimits);
    expect(m.context).toEqual({ used: 84_000, total: 200_000, pct: 42 });
    expect(m.agentes![0]).toMatchObject({ agentId: 'a1b2', used: 50_000, total: 200_000, pct: 25 });
    expect(parseMedida({ ...MEDIDA, context: { used: null, total: 200_000, pct: null } } as never)!.context.used).toBeNull();
  });

  it('recusa o que foge do formato', () => {
    const bad = [
      { ...MEDIDA, rateLimits: 'x' },
      { ...MEDIDA, rateLimits: [{ kind: 'five hour!', percentUsed: 1 }] },
      { ...MEDIDA, rateLimits: [{ kind: 'five_hour', percentUsed: -1 }] },
      { ...MEDIDA, rateLimits: [{ kind: 'five_hour', percentUsed: 1, resetsAt: 'amanhã' }] },
      { ...MEDIDA, context: { used: 1, total: 0, pct: 1 } },
      { ...MEDIDA, context: { used: 1, total: 10, pct: 101 } },
      { ...MEDIDA, measuredAt: 'agora' },
      { ...MEDIDA, model: '<b>' },
      { ...MEDIDA, agentes: [{ agentId: 'x', used: -1, measuredAt: T0 }] },
    ];
    for (const b of bad) expect(parseMedida(b as never), JSON.stringify(b).slice(0, 80)).toBeNull();
  });
});

// ---- rotas: abrir o anexo, ciclo no estado, escolha na fila, medida ----

const TOKEN = 'e'.repeat(64);
const OUT = 'cccccccc-3333-4333-8333-333333333333';
function info(id: string): SessionInfo {
  return { id, projectSlug: 'p', title: 't', titleSource: 'custom-title', state: 'PARADO', stateReason: '', lastActivity: 1, subagents: [], archived: false, costume: 'gorro', filesTouched: [] };
}

let entries: Entry[] = [];
const store: StoreLike = { getSnapshot: () => [info(SID), info(OUT)], getMessages: () => [], has: (id) => [SID, OUT].includes(id), getEntries: () => entries };

let server: Server;
let port: number;
let app: ReturnType<typeof createApp>;
let anexosDir: string;
let ponte: Ponte;
let queueFile: string;

async function raw(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-sala': '1', 'x-sala-token': TOKEN }) {
  const h = { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) };
  return fetch(`http://127.0.0.1:${port}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function http(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
  const res = await raw(method, path, body, headers);
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sala-ciclo-'));
  anexosDir = join(dir, 'anexos');
  queueFile = join(dir, 'fila.json');
  const file = join(dir, 'ponte-sessoes.json');
  writeFileSync(file, JSON.stringify({ sessoes: [{ id: SID }] }));
  entries = [];
  server = createServer((req, res) => void app.handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  ponte = new Ponte();
  app = createApp({
    host: '127.0.0.1',
    port,
    token: TOKEN,
    store,
    ponte,
    allowlist: new Allowlist(file, 0),
    loadConfig: () => DEFAULT_CONFIG,
    saveConfig: () => {},
    anexosDir,
    queueFile,
    userAgents: () => [{ name: 'revisor', description: 'Revisa', source: 'disco' }],
  });
  await http('POST', '/api/ponte/registrar', { sessionId: SID });
});

afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('abrir ou baixar o anexo pela sala', () => {
  it('imagem raster abre inline; o resto vai como download, sempre com sandbox e nosniff', async () => {
    const png = (await http('POST', '/api/ponte/anexo', { sessionId: SID, nome: 'tela.png', tipo: 'image/png', base64: b64(PNG) })).body;
    const svg = (await http('POST', '/api/ponte/anexo', { sessionId: SID, nome: 'logo.svg', tipo: 'image/svg+xml', base64: b64('<svg onload="alert(1)"></svg>') })).body;
    const html = (await http('POST', '/api/ponte/anexo', { sessionId: SID, nome: 'pagina.html', tipo: 'text/html', base64: b64('<script>alert(1)</script>') })).body;

    const r1 = await raw('GET', `/api/ponte/anexo-arquivo?sessionId=${SID}&id=${png.id}`);
    expect(r1.status).toBe(200);
    expect(r1.headers.get('content-type')).toBe('image/png');
    expect(r1.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(r1.headers.get('content-security-policy')).toContain('sandbox');
    expect(r1.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await r1.arrayBuffer())).toEqual(PNG);

    for (const a of [svg, html]) {
      const r = await raw('GET', `/api/ponte/anexo-arquivo?sessionId=${SID}&id=${a.id}`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('application/octet-stream');
      expect(r.headers.get('content-disposition')).toMatch(/^attachment; filename="/);
      expect(r.headers.get('content-security-policy')).toContain('sandbox');
      await r.arrayBuffer();
    }
  });

  it('exige token, Host e Origin certos, e só a sessão com ponte; anexo de outra sessão ou id inventado: 404', async () => {
    const png = (await http('POST', '/api/ponte/anexo', { sessionId: SID, nome: 'tela.png', tipo: 'image/png', base64: b64(PNG) })).body;
    const path = `/api/ponte/anexo-arquivo?sessionId=${SID}&id=${png.id}`;
    expect((await raw('GET', path, undefined, {})).status).toBe(403); // sem x-sala
    expect((await raw('GET', path, undefined, { 'x-sala': '1' })).status).toBe(401);
    expect((await raw('GET', path, undefined, { 'x-sala': '1', 'x-sala-token': TOKEN, origin: 'https://mal.example' })).status).toBe(403);
    expect((await raw('GET', `/api/ponte/anexo-arquivo?sessionId=${OUT}&id=${png.id}`)).status).toBe(404);
    expect((await raw('GET', `/api/ponte/anexo-arquivo?sessionId=${SID}&id=55555555-5555-4555-8555-555555555555`)).status).toBe(404);
    expect((await raw('GET', `/api/ponte/anexo-arquivo?sessionId=${SID}&id=..%2F..%2Ftoken`)).status).toBe(404);
  });

  it('caminho adulterado (fora da pasta da sessão) ou arquivo já apagado: 404', () => {
    const r = saveAttachment(anexosDir, SID, 'a.txt', 'text/plain', b64('oi'));
    if (!r.ok) throw new Error('não gravou');
    expect(arquivoDoAnexo(anexosDir, SID, r.anexo)).not.toBeNull();
    expect(arquivoDoAnexo(anexosDir, SID, { ...r.anexo, caminho: join(anexosDir, '..', 'token') })).toBeNull();
    expect(arquivoDoAnexo(anexosDir, OUT, r.anexo)).toBeNull();
    expect(arquivoDoAnexo(anexosDir, SID, { ...r.anexo, nome: '../token' })).toBeNull();
    unlinkSync(r.anexo.caminho);
    expect(arquivoDoAnexo(anexosDir, SID, r.anexo)).toBeNull();
  });
});

describe('estado com o ciclo dos anexos', () => {
  it('mostra enviado, depois lido pelo Claude com a ferramenta e os arquivos produzidos, e quando expira', async () => {
    const up = (await http('POST', '/api/ponte/anexo', { sessionId: SID, nome: 'notas.md', tipo: 'text/markdown', base64: b64('# oi') })).body;
    const sent = (await http('POST', '/api/ponte/enviar', { sessionId: SID, text: 'lê', anexos: [up.id] })).body;
    let st = (await http('GET', `/api/ponte/estado?sessionId=${SID}`)).body;
    let a = st.respostas[0].anexos[0];
    expect(a).toMatchObject({ nome: 'notas.md', estado: 'enviado', produzidos: [] });
    expect(a.caminho).toBeUndefined();
    expect(a.expiraEm - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);

    await http('POST', '/api/ponte/confirmar', { sessionId: SID, id: sent.id, como: 'vez' });
    const now = Date.now();
    entries = tx([tool(now + 500, 'Read', { file_path: join(anexosDir, SID, `${up.id}-notas.md`) }), tool(now + 600, 'Write', { file_path: 'C:\\repo\\saida.md' }), fim(now + 700)]);
    st = (await http('GET', `/api/ponte/estado?sessionId=${SID}`)).body;
    a = st.respostas[0].anexos[0];
    expect(a).toMatchObject({ estado: 'lido', ferramenta: 'Read', produzidos: ['C:\\repo\\saida.md'] });
  });
});

describe('escolha na fila e agentes', () => {
  it('a resposta leva modelo, esforço e agente até o mod; fixar sem texto vale', async () => {
    expect((await http('POST', '/api/ponte/enviar', { sessionId: SID, text: 'faz', escolha: { modelo: 'haiku', esforco: 'low', agente: 'Explore' } })).status).toBe(200);
    expect((await http('POST', '/api/ponte/enviar', { sessionId: SID, text: '', escolha: { modelo: 'opus', fixar: true } })).status).toBe(200);
    expect((await http('POST', '/api/ponte/enviar', { sessionId: SID, text: 'x', escolha: { modelo: 'gpt-9' } })).status).toBe(400);
    expect((await http('POST', '/api/ponte/enviar', { sessionId: SID, text: '', escolha: { modelo: 'opus' } })).status).toBe(400);
    const fila = (await http('GET', `/api/ponte/respostas?sessionId=${SID}&ocupada=0&modelo=claude-opus-5-5&fixo=opus`)).body.respostas;
    expect(fila[0]).toMatchObject({ text: 'faz', modelo: 'haiku', esforco: 'low', agente: 'Explore' });
    expect(fila[1]).toMatchObject({ text: '', modelo: 'opus', fixar: true });
    const st = (await http('GET', `/api/ponte/estado?sessionId=${SID}`)).body;
    expect(st.modelo).toEqual({ atual: 'claude-opus-5-5', fixo: 'opus' });
    expect(st.respostas[0].escolha).toEqual({ modelo: 'haiku', esforco: 'low', agente: 'Explore' });
    // sobrevive a um reinício (vai para o arquivo da fila)
    const salvo = JSON.parse(readFileSync(queueFile, 'utf8'));
    const p2 = new Ponte();
    p2.loadState(salvo);
    expect(p2.pending(SID)[0]).toMatchObject({ modelo: 'haiku', agente: 'Explore' });
  });

  it('agentes: do disco até o mod mandar; mod fora da lista 403; sala sem ponte 404', async () => {
    expect((await http('GET', `/api/ponte/agentes?sessionId=${SID}`)).body).toEqual({ fonte: 'disco', agentes: [{ name: 'revisor', description: 'Revisa', source: 'disco' }] });
    const agentes = [{ name: 'Explore', description: 'Busca no código', source: 'built-in' }];
    expect((await http('POST', '/api/ponte/agentes', { sessionId: SID, agentes })).status).toBe(200);
    expect((await http('GET', `/api/ponte/agentes?sessionId=${SID}`)).body).toEqual({ fonte: 'sessao', agentes });
    expect((await http('POST', '/api/ponte/agentes', { sessionId: OUT, agentes })).status).toBe(403);
    expect((await http('GET', `/api/ponte/agentes?sessionId=${OUT}`)).status).toBe(404);
    expect((await http('POST', '/api/ponte/agentes', { sessionId: SID, agentes: [{ name: 1 }] })).status).toBe(400);
  });
});

describe('rota da medida', () => {
  it('guarda a última, põe no snapshot e no arquivo da fila; mais velha não substitui', async () => {
    expect((await http('POST', '/api/ponte/medida', { sessionId: SID, ...MEDIDA })).status).toBe(200);
    const s = app.visibleSessions().find((x) => x.id === SID)!;
    expect(s.medida?.rateLimits[0]).toEqual({ kind: 'five_hour', percentUsed: 23.5, resetsAt: '2026-11-30T17:00:00.000Z' });
    expect(s.medida?.context.pct).toBe(42);
    expect((await http('POST', '/api/ponte/medida', { sessionId: SID, ...MEDIDA, measuredAt: T0 - 1, context: { used: 1, total: 10, pct: 10 } })).status).toBe(200);
    expect(app.visibleSessions().find((x) => x.id === SID)!.medida?.context.pct).toBe(42);
    const p2 = new Ponte();
    p2.loadState(JSON.parse(readFileSync(queueFile, 'utf8')));
    expect(p2.medidaOf(SID)?.model).toBe('claude-opus-5-5');
  });

  it('token, lista e formato', async () => {
    expect((await http('POST', '/api/ponte/medida', { sessionId: SID, ...MEDIDA }, { 'x-sala': '1' })).status).toBe(401);
    expect((await http('POST', '/api/ponte/medida', { sessionId: OUT, ...MEDIDA })).status).toBe(403);
    expect((await http('POST', '/api/ponte/medida', { sessionId: SID, ...MEDIDA, rateLimits: [{}] })).status).toBe(400);
    expect((await http('POST', '/api/ponte/medida', { sessionId: 'x', ...MEDIDA })).status).toBe(400);
    expect(app.visibleSessions().find((x) => x.id === SID)!.medida).toBeUndefined();
  });
});
