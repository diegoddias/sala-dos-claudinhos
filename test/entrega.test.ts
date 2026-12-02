// "na fila", "aguardando a vez", "entregue" e "Entregar agora" (urgente): a Ponte, as rotas e a
// situação mostrada no crachá.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte, MAX_PENDING_PER_SESSION, STUCK_MS } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG } from '../shared/types.ts';
import { sessaoOcupada, situacaoResposta } from '../web/src/ui/entrega.ts';

const TOKEN = 'd'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; // na lista, com ponte
const B = 'bbbbbbbb-2222-4222-8222-222222222222'; // na lista, mod nunca falou
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora da lista

describe('Ponte: as três situações', () => {
  it('na fila → aguardando (o mod pegou) → entregue, com o modo da entrega', () => {
    let now = 1_000;
    const p = new Ponte(() => now);
    const r = p.enqueue(A, 'oi');
    if (!r.ok) throw new Error();
    expect(p.status(A).respostas[0]!.status).toBe('na-fila');
    now += 10;
    expect(p.receive(A, r.reply.id)).toBe(true);
    expect(p.status(A).respostas[0]).toMatchObject({ status: 'aguardando', receivedAt: 1_010 });
    // ainda aparece para o mod (para ver se vira urgente); ele não entrega duas vezes
    expect(p.pending(A).map((x) => x.id)).toEqual([r.reply.id]);
    expect(p.ack(A, r.reply.id, 'vez')).toBe(true);
    expect(p.status(A).respostas[0]).toMatchObject({ status: 'entregue', como: 'vez' });
    expect(p.pending(A)).toEqual([]);
    // depois de entregue, "recebida" atrasada não volta a situação
    p.receive(A, r.reply.id);
    expect(p.status(A).respostas[0]!.status).toBe('entregue');
  });

  it('urgente: no envio ou depois; vai para o mod; entregue não pode mais', () => {
    const p = new Ponte(() => 5_000);
    const a = p.enqueue(A, 'já', [], true);
    const b = p.enqueue(A, 'depois');
    if (!a.ok || !b.ok) throw new Error();
    expect(a.reply.urgente).toBe(true);
    expect(b.reply.urgente).toBeUndefined();
    expect(p.urge(A, b.reply.id).ok).toBe(true);
    expect(p.pending(A)).toEqual([
      { id: a.reply.id, text: 'já', urgente: true },
      { id: b.reply.id, text: 'depois', urgente: true },
    ]);
    p.ack(A, a.reply.id, 'no-meio');
    expect(p.urge(A, a.reply.id)).toMatchObject({ ok: false, status: 409 });
    expect(p.urge(A, 'nao-existe')).toMatchObject({ ok: false, status: 404 });
    expect(p.status(A).respostas[0]).toMatchObject({ status: 'entregue', como: 'no-meio' });
  });

  it('urgente fora do formato é recusado', () => {
    const p = new Ponte();
    expect(p.enqueue(A, 'x', [], 'sim').ok).toBe(false);
    expect(p.enqueue(A, 'x', [], 1).ok).toBe(false);
  });

  it('o limite da fila conta as que aguardam a vez', () => {
    const p = new Ponte();
    for (let i = 0; i < MAX_PENDING_PER_SESSION; i++) {
      const r = p.enqueue(A, `r${i}`);
      if (r.ok) p.receive(A, r.reply.id);
    }
    expect(p.enqueue(A, 'mais uma').ok).toBe(false);
  });

  it('"presa" (mod antigo) só para quem ficou na fila; aguardando a vez é esperado', () => {
    let now = 1_000;
    const p = new Ponte(() => now);
    const a = p.enqueue(A, 'a');
    const b = p.enqueue(A, 'b');
    if (!a.ok || !b.ok) throw new Error();
    p.receive(A, b.reply.id);
    now += STUCK_MS + 1;
    p.touch(A);
    const st = p.status(A).respostas;
    expect(st.find((r) => r.id === a.reply.id)?.presa).toBe(true);
    expect(st.find((r) => r.id === b.reply.id)?.presa).toBeUndefined();
  });

  it('aguardando, urgente e o modo sobrevivem a um reinício', () => {
    const p = new Ponte(() => 2_000);
    const a = p.enqueue(A, 'a', [], true);
    const b = p.enqueue(A, 'b');
    if (!a.ok || !b.ok) throw new Error();
    p.receive(A, a.reply.id);
    p.ack(A, b.reply.id, 'no-meio');
    const q = new Ponte(() => 3_000);
    q.loadState(JSON.parse(JSON.stringify(p.saveState())));
    expect(q.status(A).respostas.map((r) => [r.status, r.urgente, r.como])).toEqual([
      ['aguardando', true, undefined],
      ['entregue', undefined, 'no-meio'],
    ]);
  });

  it('ocupada só aparece com a ponte conectada', () => {
    let now = 1_000;
    const p = new Ponte(() => now);
    p.touch(A);
    p.setBusy(A, true);
    expect(p.status(A).ocupada).toBe(true);
    now += 60_000;
    expect(p.status(A).ocupada).toBeUndefined();
  });
});

describe('rotas', () => {
  const store: StoreLike = { getSnapshot: () => [], getMessages: () => [], has: (id) => [A, B, C].includes(id) };
  let server: Server;
  let port: number;
  let now: number;
  let ponte: Ponte;
  let app: ReturnType<typeof createApp>;

  async function http(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { 'x-sala': '1', 'x-sala-token': TOKEN, ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...opts.headers };
    for (const [k, v] of Object.entries(headers)) if (v === '') delete headers[k];
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }

  /** fetch não deixa trocar o Host; node:http deixa (DNS rebinding) */
  function rawStatus(path: string, host: string, body: unknown): Promise<number> {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify(body);
      const req = request(
        { host: '127.0.0.1', port, path, method: 'POST', headers: { host, 'x-sala': '1', 'x-sala-token': TOKEN, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end(data);
    });
  }

  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-entrega-'));
    const file = join(dir, 'ponte-sessoes.json');
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }, { id: B }] }));
    now = 1_000_000_000;
    ponte = new Ponte(() => now);
    server = createServer((req, res) => void app.handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
    app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte, allowlist: new Allowlist(file, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {} });
  });

  afterEach(async () => {
    app.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('o caminho inteiro: enviar, o mod pega (ocupada), Entregar agora, o mod entrega no meio da vez', async () => {
    expect((await http('POST', '/api/ponte/registrar', { body: { sessionId: A } })).status).toBe(200);
    const sent = await http('POST', '/api/ponte/enviar', { body: { sessionId: A, text: 'oi' } });
    expect(sent.status).toBe(200);
    const id = sent.body.id as string;

    const poll = await http('GET', `/api/ponte/respostas?sessionId=${A}&ocupada=1`);
    expect(poll.body.respostas).toEqual([{ id, text: 'oi' }]);
    expect((await http('POST', '/api/ponte/recebida', { body: { sessionId: A, id } })).status).toBe(200);
    let st = (await http('GET', `/api/ponte/estado?sessionId=${A}`)).body;
    expect(st.ocupada).toBe(true);
    expect(st.respostas[0].status).toBe('aguardando');

    expect((await http('POST', '/api/ponte/urgente', { body: { sessionId: A, id } })).body).toMatchObject({ id, urgente: true, status: 'aguardando' });
    expect((await http('GET', `/api/ponte/respostas?sessionId=${A}&ocupada=1`)).body.respostas).toEqual([{ id, text: 'oi', urgente: true }]);
    expect((await http('POST', '/api/ponte/confirmar', { body: { sessionId: A, id, como: 'no-meio' } })).status).toBe(200);
    st = (await http('GET', `/api/ponte/estado?sessionId=${A}`)).body;
    expect(st.respostas[0]).toMatchObject({ status: 'entregue', como: 'no-meio', urgente: true });
    // já entregue: Entregar agora não faz mais nada
    expect((await http('POST', '/api/ponte/urgente', { body: { sessionId: A, id } })).status).toBe(409);
    // o mod para de receber
    expect((await http('GET', `/api/ponte/respostas?sessionId=${A}&ocupada=0`)).body.respostas).toEqual([]);
    expect((await http('GET', `/api/ponte/estado?sessionId=${A}`)).body.ocupada).toBe(false);
  });

  it('Enviar agora: urgente já no envio; urgente só aceita booleano', async () => {
    await http('POST', '/api/ponte/registrar', { body: { sessionId: A } });
    const sent = await http('POST', '/api/ponte/enviar', { body: { sessionId: A, text: 'agora', urgente: true } });
    expect(sent.body).toMatchObject({ status: 'na-fila', urgente: true });
    expect((await http('POST', '/api/ponte/enviar', { body: { sessionId: A, text: 'x', urgente: 'sim' } })).status).toBe(400);
  });

  it('confirmar com modo desconhecido é recusado', async () => {
    await http('POST', '/api/ponte/registrar', { body: { sessionId: A } });
    const id = (await http('POST', '/api/ponte/enviar', { body: { sessionId: A, text: 'oi' } })).body.id;
    expect((await http('POST', '/api/ponte/confirmar', { body: { sessionId: A, id, como: 'qualquer' } })).status).toBe(400);
  });

  it('segurança: token, x-sala, Host, Origin e a lista valem para recebida e urgente', async () => {
    await http('POST', '/api/ponte/registrar', { body: { sessionId: A } });
    const id = (await http('POST', '/api/ponte/enviar', { body: { sessionId: A, text: 'oi' } })).body.id;
    for (const path of ['/api/ponte/recebida', '/api/ponte/urgente']) {
      const body = { sessionId: A, id };
      expect((await http('POST', path, { body, headers: { 'x-sala-token': 'e'.repeat(64) } })).status).toBe(401);
      expect((await http('POST', path, { body, headers: { 'x-sala-token': '' } })).status).toBe(401);
      expect((await http('POST', path, { body, headers: { 'x-sala': '' } })).status).toBe(403);
      expect((await http('POST', path, { body, headers: { origin: 'https://evil.example' } })).status).toBe(403);
      expect((await http('POST', path, { body, headers: { referer: 'https://evil.example/x' } })).status).toBe(403);
      expect(await rawStatus(path, `evil.example:${port}`, body)).toBe(403);
      expect((await http('OPTIONS', path)).status).toBe(403);
    }
    // o mod de uma conversa fora da lista: 403; a sala, numa conversa sem ponte ou fora da lista: 404
    expect((await http('POST', '/api/ponte/recebida', { body: { sessionId: C, id } })).status).toBe(403);
    expect((await http('POST', '/api/ponte/urgente', { body: { sessionId: C, id } })).status).toBe(404);
    expect((await http('POST', '/api/ponte/urgente', { body: { sessionId: B, id } })).status).toBe(404);
    // a resposta de uma sessão não é achada pela outra
    await http('POST', '/api/ponte/registrar', { body: { sessionId: B } });
    expect((await http('POST', '/api/ponte/urgente', { body: { sessionId: B, id } })).status).toBe(404);
    expect((await http('POST', '/api/ponte/recebida', { body: { sessionId: B, id } })).status).toBe(404);
    expect(ponte.status(A).respostas[0]).toMatchObject({ status: 'na-fila' });
    expect(ponte.status(A).respostas[0]!.urgente).toBeUndefined();
  });
});

describe('crachá: a situação de cada resposta', () => {
  it('rótulos e quando oferecer Entregar agora', () => {
    expect(situacaoResposta({ status: 'na-fila', createdAt: 1 })).toEqual({ rotulo: 'na fila', classe: 'na-fila', podeForcar: true });
    expect(situacaoResposta({ status: 'aguardando', createdAt: 1 })).toEqual({ rotulo: 'aguardando a vez', classe: 'aguardando', podeForcar: true });
    expect(situacaoResposta({ status: 'aguardando', createdAt: 1, urgente: true }).podeForcar).toBe(false);
    expect(situacaoResposta({ status: 'aguardando', createdAt: 1, urgente: true }).rotulo).toBe('entregando agora');
    expect(situacaoResposta({ status: 'entregue', createdAt: 1, como: 'no-meio' }).rotulo).toBe('entregue no meio da vez');
    expect(situacaoResposta({ status: 'entregue', createdAt: 1, como: 'vez' })).toEqual({ rotulo: 'entregue', classe: 'entregue', podeForcar: false });
    expect(situacaoResposta({ status: 'na-fila', createdAt: 1, presa: true }).podeForcar).toBe(false);
  });

  it('ocupada: o mod manda; sem ele, o estado do transcript', () => {
    expect(sessaoOcupada(true, 'PARADO')).toBe(true);
    expect(sessaoOcupada(false, 'TRABALHANDO')).toBe(false);
    expect(sessaoOcupada(undefined, 'TRABALHANDO')).toBe(true);
    expect(sessaoOcupada(undefined, 'DUVIDA')).toBe(false);
  });
});
