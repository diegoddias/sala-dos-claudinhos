import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRequest, hostAllowed, tokensEqual, MAX_REPLY_CHARS } from '../server/security.ts';
import { ensureToken } from '../server/token.ts';
import { Ponte, MAX_PENDING_PER_SESSION, CONNECTED_WINDOW_MS } from '../server/ponte.ts';

const PORT = 4777;
const TOKEN = 'a'.repeat(64);
const SID = '11111111-1111-4111-8111-111111111111';

const req = (method: string, path: string, headers: Record<string, string> = {}) => ({
  method,
  path,
  headers: { host: '127.0.0.1:4777', ...headers },
});
const ponteHeaders = { 'x-sala': '1', 'x-sala-token': TOKEN };

describe('Host (DNS rebinding)', () => {
  it('aceita só loopback na porta do servidor', () => {
    expect(hostAllowed('127.0.0.1:4777', PORT)).toBe(true);
    expect(hostAllowed('localhost:4777', PORT)).toBe(true);
    expect(hostAllowed('[::1]:4777', PORT)).toBe(true);
    expect(hostAllowed('evil.example.com:4777', PORT)).toBe(false);
    expect(hostAllowed('127.0.0.1:5000', PORT)).toBe(false);
    expect(hostAllowed('127.0.0.1', PORT)).toBe(false);
    expect(hostAllowed(undefined, PORT)).toBe(false);
  });

  it('checkRequest recusa Host estranho até num GET', () => {
    expect(checkRequest({ ...req('GET', '/api/sessions'), headers: { host: 'rebind.attacker.test:4777' } }, PORT, TOKEN)?.status).toBe(403);
  });
});

describe('Origin e Referer', () => {
  it('recusa origem de outro site', () => {
    const r = checkRequest(req('POST', '/api/ponte/enviar', { ...ponteHeaders, origin: 'https://evil.example', 'content-type': 'application/json' }), PORT, TOKEN);
    expect(r).toMatchObject({ status: 403, erro: 'origem não permitida' });
  });

  it('recusa "null" (iframe sandbox, arquivo local)', () => {
    expect(checkRequest(req('GET', '/api/sessions', { origin: 'null' }), PORT, TOKEN)?.status).toBe(403);
  });

  it('recusa referer de outro site, inclusive prefixo enganoso', () => {
    expect(checkRequest(req('GET', '/api/sessions', { referer: 'https://evil.example/x' }), PORT, TOKEN)?.status).toBe(403);
    expect(checkRequest(req('GET', '/api/sessions', { referer: 'http://127.0.0.1:47770/' }), PORT, TOKEN)?.status).toBe(403);
    expect(checkRequest(req('GET', '/api/sessions', { referer: 'http://127.0.0.1:4777/' }), PORT, TOKEN)).toBeNull();
  });

  it('aceita a própria origem', () => {
    const r = checkRequest(
      req('POST', '/api/ponte/enviar', { ...ponteHeaders, origin: 'http://127.0.0.1:4777', 'content-type': 'application/json' }),
      PORT,
      TOKEN,
    );
    expect(r).toBeNull();
  });

  it('sem Origin (o mod, pela rede do host) segue para as outras checagens', () => {
    expect(checkRequest(req('GET', '/api/ponte/respostas', ponteHeaders), PORT, TOKEN)).toBeNull();
  });

  it('preflight OPTIONS nunca é liberado', () => {
    expect(checkRequest(req('OPTIONS', '/api/ponte/enviar'), PORT, TOKEN)?.status).toBe(403);
  });
});

describe('CSRF: cabeçalho próprio e JSON', () => {
  it('escrita sem x-sala é recusada (um form HTML não manda cabeçalho próprio)', () => {
    const r = checkRequest(req('PUT', '/api/config', { 'content-type': 'application/json' }), PORT, TOKEN);
    expect(r).toMatchObject({ status: 403, erro: 'cabeçalho x-sala ausente' });
  });

  it('escrita com text/plain é recusada', () => {
    const r = checkRequest(req('PUT', '/api/config', { 'x-sala': '1', 'content-type': 'text/plain' }), PORT, TOKEN);
    expect(r?.status).toBe(415);
  });

  it('rotas da ponte pedem x-sala mesmo no GET', () => {
    expect(checkRequest(req('GET', '/api/ponte/estado', { 'x-sala-token': TOKEN }), PORT, TOKEN)?.status).toBe(403);
  });

  it('leitura comum não precisa de cabeçalho', () => {
    expect(checkRequest(req('GET', '/api/sessions'), PORT, TOKEN)).toBeNull();
  });
});

describe('token', () => {
  it('rotas da ponte exigem o token certo', () => {
    expect(checkRequest(req('GET', '/api/ponte/respostas', { 'x-sala': '1' }), PORT, TOKEN)?.status).toBe(401);
    expect(checkRequest(req('GET', '/api/ponte/respostas', { 'x-sala': '1', 'x-sala-token': 'b'.repeat(64) }), PORT, TOKEN)?.status).toBe(401);
    expect(checkRequest(req('GET', '/api/ponte/respostas', { 'x-sala': '1', 'x-sala-token': 'a' }), PORT, TOKEN)?.status).toBe(401);
  });

  it('tokensEqual não aceita vazio', () => {
    expect(tokensEqual('', '')).toBe(false);
    expect(tokensEqual(undefined, TOKEN)).toBe(false);
    expect(tokensEqual(TOKEN, TOKEN)).toBe(true);
  });

  it('ensureToken gera 32 bytes aleatórios e reaproveita o arquivo', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sala-')), 'sub', 'token');
    const t1 = ensureToken(file);
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(file, 'utf8').trim()).toBe(t1);
    expect(ensureToken(file)).toBe(t1);
    const other = ensureToken(join(mkdtempSync(join(tmpdir(), 'sala-')), 'token'));
    expect(other).not.toBe(t1);
  });
});

describe('Ponte (fila de respostas)', () => {
  it('entrega uma vez: some da fila depois da confirmação, e confirmar de novo é inofensivo', () => {
    const p = new Ponte(() => 1000);
    const r = p.enqueue(SID, 'oi');
    expect(r.ok).toBe(true);
    const id = r.ok ? r.reply.id : '';
    expect(p.pending(SID)).toEqual([{ id, text: 'oi' }]);
    expect(p.ack(SID, id)).toBe(true);
    expect(p.pending(SID)).toEqual([]);
    expect(p.ack(SID, id)).toBe(true);
    expect(p.status(SID).respostas[0]).toMatchObject({ id, status: 'entregue', deliveredAt: 1000 });
  });

  it('limita tamanho e quantidade na fila', () => {
    const p = new Ponte();
    expect(p.enqueue(SID, 'x'.repeat(MAX_REPLY_CHARS + 1)).ok).toBe(false);
    expect(p.enqueue(SID, '   ').ok).toBe(false);
    for (let i = 0; i < MAX_PENDING_PER_SESSION; i++) expect(p.enqueue(SID, `r${i}`).ok).toBe(true);
    expect(p.enqueue(SID, 'mais uma').ok).toBe(false);
  });

  it('conectada só enquanto o mod consulta', () => {
    let now = 0;
    const p = new Ponte(() => now);
    expect(p.connected(SID)).toBe(false);
    p.touch(SID);
    now = CONNECTED_WINDOW_MS;
    expect(p.connected(SID)).toBe(true);
    now = CONNECTED_WINDOW_MS + 1;
    expect(p.connected(SID)).toBe(false);
  });

  it('o resumo do SSE não leva texto', () => {
    const p = new Ponte();
    p.enqueue(SID, 'segredo');
    expect(JSON.stringify(p.summary())).not.toContain('segredo');
  });
});
