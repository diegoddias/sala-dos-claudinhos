// A fila de respostas sobrevive a um reinício do servidor (fila-<porta>.json) e avisa quando o mod
// antigo não entrega.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte, DELIVERED_KEEP_MS, STUCK_MS, CONNECTED_WINDOW_MS } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG } from '../shared/types.ts';

const SID = 'aaaaaaaa-1111-4111-8111-111111111111';
const OTHER = 'bbbbbbbb-2222-4222-8222-222222222222';
const SECRET = 'texto secreto da resposta 42';
const Q = [{ question: 'Qual?', header: 'Qual', multiSelect: false, options: [{ label: 'A', description: '' }, { label: 'B', description: '' }] }];

describe('Ponte: guardar e recuperar', () => {
  it('cada mudança na fila avisa (para gravar)', () => {
    let now = 1_000_000;
    const p = new Ponte(() => now);
    let n = 0;
    p.onChange = () => n++;
    const r = p.enqueue(SID, 'oi');
    expect(n).toBe(1);
    if (!r.ok) throw new Error();
    p.ack(SID, r.reply.id);
    expect(n).toBe(2);
    p.ack(SID, r.reply.id); // de novo: nada muda
    expect(n).toBe(2);
    p.openQuestion(SID, 'toolu_1', Q);
    expect(n).toBe(3);
    expect(p.answerQuestion(SID, 'toolu_1', [{ escolhas: ['A'] }]).ok).toBe(true);
    expect(n).toBe(4);
    p.closeQuestion(SID, 'toolu_1', 'sala');
    expect(n).toBe(5);
    now += 1;
  });

  it('a fila, as entregues recentes e a resposta a uma pergunta voltam depois de reiniciar', () => {
    let now = 5_000_000;
    const a = new Ponte(() => now);
    const r1 = a.enqueue(SID, 'primeira');
    const r2 = a.enqueue(SID, 'segunda');
    if (!r1.ok || !r2.ok) throw new Error();
    a.ack(SID, r1.reply.id);
    a.openQuestion(OTHER, 'toolu_9', Q);
    a.answerQuestion(OTHER, 'toolu_9', [{ escolhas: ['B'] }]);
    const saved = JSON.parse(JSON.stringify(a.saveState()));

    now += 5000;
    const b = new Ponte(() => now);
    b.loadState(saved);
    expect(b.pending(SID)).toEqual([{ id: r2.reply.id, text: 'segunda' }]);
    expect(b.status(SID).respostas.map((r) => [r.text, r.status])).toEqual([
      ['primeira', 'entregue'],
      ['segunda', 'na-fila'],
    ]);
    // o mod pergunta pela resposta da pergunta e recebe o que a sala respondeu antes do reinício
    expect(b.pollQuestion(OTHER, 'toolu_9').answers).toBeDefined();
  });

  it('entregues ficam uma hora e depois saem; as da fila nunca saem', () => {
    let now = 9_000_000;
    const p = new Ponte(() => now);
    const r1 = p.enqueue(SID, 'entregue');
    p.enqueue(SID, 'na fila');
    if (!r1.ok) throw new Error();
    p.ack(SID, r1.reply.id);
    now += DELIVERED_KEEP_MS - 1000;
    expect(p.prune()).toBe(false);
    now += 2000;
    expect(p.prune()).toBe(true);
    expect(p.status(SID).respostas.map((r) => r.text)).toEqual(['na fila']);
    // e o que vem do disco também é podado
    const q = new Ponte(() => now);
    q.loadState({ versao: 1, respostas: [{ id: r1.reply.id, sessionId: SID, text: 'velha', status: 'entregue', createdAt: 1, deliveredAt: 2 }], perguntas: {} });
    expect(q.status(SID).respostas).toEqual([]);
  });

  it('itens fora do formato no arquivo são ignorados', () => {
    const p = new Ponte(() => 10_000);
    p.loadState({
      versao: 1,
      respostas: [
        null,
        { id: 'x', sessionId: SID, text: 'a', status: 'na-fila', createdAt: 1 },
        { id: 'cccccccc-3333-4333-8333-333333333333', sessionId: 'nao-uuid', text: 'a', status: 'na-fila', createdAt: 1 },
        { id: 'dddddddd-4444-4444-8444-444444444444', sessionId: SID, text: 'a', status: 'estranha', createdAt: 1 },
        { id: 'eeeeeeee-5555-4555-8555-555555555555', sessionId: SID, text: 'z'.repeat(9000), status: 'na-fila', createdAt: 1 },
        { id: 'ffffffff-6666-4666-8666-666666666666', sessionId: SID, text: 'boa', status: 'na-fila', createdAt: 5 },
      ],
      perguntas: { [SID]: { toolUseId: 'toolu_x', questions: [], status: 'aberta', createdAt: 1 }, lixo: {} },
    });
    expect(p.pending(SID).map((r) => r.text)).toEqual(['boa']);
    expect(p.question(SID)).toBeUndefined();
    p.loadState('lixo');
    p.loadState(null);
  });

  it('na fila há mais de um minuto com a ponte conectada: não entregue, precisa do /reload-plugins', () => {
    let now = 20_000_000;
    const p = new Ponte(() => now);
    p.touch(SID);
    p.enqueue(SID, 'oi');
    now += STUCK_MS - 1000;
    p.touch(SID);
    expect(p.status(SID).respostas[0].presa).toBeUndefined();
    now += 2000;
    p.touch(SID);
    expect(p.status(SID).respostas[0].presa).toBe(true);
    // sem a ponte conectada é só "na fila" (a conversa pode estar fechada)
    now += CONNECTED_WINDOW_MS + 1000;
    expect(p.status(SID).respostas[0].presa).toBeUndefined();
  });
});

describe('servidor: fila-<porta>.json', () => {
  let server: Server | null = null;
  let app: ReturnType<typeof createApp> | null = null;
  afterEach(async () => {
    app?.close();
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = null;
    app = null;
    vi.restoreAllMocks();
  });

  const store: StoreLike = { getSnapshot: () => [], getMessages: () => [], has: (id) => id === SID };

  async function start(dir: string) {
    const s = createServer((req, res) => void app!.handler(req, res));
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const port = (s.address() as AddressInfo).port;
    server = s;
    app = createApp({
      host: '127.0.0.1',
      port,
      token: 'c'.repeat(64),
      store,
      ponte: new Ponte(),
      allowlist: new Allowlist(join(dir, 'ponte-sessoes.json'), 0),
      loadConfig: () => DEFAULT_CONFIG,
      saveConfig: () => {},
      queueFile: join(dir, 'fila-teste.json'),
    });
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: { 'x-sala': '1', 'x-sala-token': 'c'.repeat(64), ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: (await res.json()) as any };
    };
    return call;
  }

  it('grava a cada mudança, de forma atômica, e o servidor novo entrega o que ficou', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-fila-'));
    writeFileSync(join(dir, 'ponte-sessoes.json'), JSON.stringify({ sessoes: [{ id: SID }] }));
    const logs: unknown[] = [];
    for (const k of ['log', 'error', 'warn', 'info'] as const) vi.spyOn(console, k).mockImplementation((...a) => void logs.push(a));

    let call = await start(dir);
    expect((await call('POST', '/api/ponte/registrar', { sessionId: SID })).status).toBe(200);
    expect((await call('POST', '/api/ponte/enviar', { sessionId: SID, text: SECRET })).status).toBe(200);
    const file = join(dir, 'fila-teste.json');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain(SECRET);
    // nenhum temporário largado para trás
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

    // reinicia: Ponte nova, mesmo arquivo
    app!.close();
    await new Promise<void>((r) => server!.close(() => r()));
    call = await start(dir);
    const r = await call('GET', `/api/ponte/respostas?sessionId=${SID}`);
    expect(r.status).toBe(200);
    expect(r.body.respostas.map((x: { text: string }) => x.text)).toEqual([SECRET]);

    // o mod confirma: some da fila e o arquivo registra a entrega
    await call('POST', '/api/ponte/confirmar', { sessionId: SID, id: r.body.respostas[0].id });
    expect((await call('GET', `/api/ponte/respostas?sessionId=${SID}`)).body.respostas).toEqual([]);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.respostas[0].status).toBe('entregue');

    // o texto nunca foi para o log
    expect(JSON.stringify(logs)).not.toContain(SECRET);
  });

  it('arquivo estragado não impede o servidor de subir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-fila-'));
    writeFileSync(join(dir, 'fila-teste.json'), '{ quebrado');
    writeFileSync(join(dir, 'ponte-sessoes.json'), JSON.stringify({ sessoes: [{ id: SID }] }));
    const call = await start(dir);
    expect((await call('GET', `/api/ponte/respostas?sessionId=${SID}`)).body.respostas).toEqual([]);
  });
});
