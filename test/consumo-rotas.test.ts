// GET /api/consumo e o resumo no snapshot: só sessões com ponte (404 para as outras), Host checado.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type ConsumoLike, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG, type ConsumoDetalhe, type SessionInfo } from '../shared/types.ts';
import { contextoDe, planoDaSala } from '../web/src/consumo.ts';

const TOKEN = 'c'.repeat(64);
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; // com ponte
const C = 'cccccccc-3333-4333-8333-333333333333'; // fora da lista

const info = (id: string): SessionInfo => ({
  id, projectSlug: 'p', title: id, titleSource: 'id', state: 'PARADO', stateReason: '', lastActivity: 1, subagents: [], archived: false, costume: 'gorro', filesTouched: [],
});
const zero = { entrada: 0, saida: 0, cacheEscrita: 0, cacheLeitura: 0 };
const detalhe = (id: string): ConsumoDetalhe => ({
  sessionId: id, dia: '2026-11-30', hoje: { ...zero, saida: 10 }, total: { ...zero, saida: 10 }, principal: { hoje: zero, total: zero }, porModelo: [], subagentes: [], parcial: false, contexto: 1234,
});
const pedidos: string[] = [];
const consumo: ConsumoLike = {
  resumo: (id) => ({ hoje: 10, contexto: 1234 }),
  detalhe: (id) => {
    pedidos.push(id);
    return detalhe(id);
  },
};
const store: StoreLike = { getSnapshot: () => [info(A), info(C)], getMessages: () => [], has: (id) => id === A || id === C };

let server: Server;
let port: number;
let app: ReturnType<typeof createApp>;
// node:http e não fetch: o fetch não deixa trocar o Host
const get = (path: string, host?: string, post?: unknown) =>
  new Promise<{ status: number; body: any }>((resolve, reject) => {
    const headers: Record<string, string> = { host: host ?? `127.0.0.1:${port}` };
    if (post !== undefined) Object.assign(headers, { 'x-sala': '1', 'x-sala-token': TOKEN, 'content-type': 'application/json' });
    const req = request({ host: '127.0.0.1', port, path, method: post === undefined ? 'GET' : 'POST', headers }, (res) => {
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
    req.end(post === undefined ? undefined : JSON.stringify(post));
  });

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sala-consumo-rotas-'));
  const file = join(dir, 'ponte-sessoes.json');
  writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }] }));
  const ponte = new Ponte();
  server = createServer((req, res) => void app.handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte, allowlist: new Allowlist(file, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, consumo });
  ponte.touch(A);
  pedidos.length = 0;
});
afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('/api/consumo', () => {
  it('de uma sessão com ponte: o detalhe e a tabela de preços marcada como estimativa', async () => {
    const r = await get(`/api/consumo?sessionId=${A}`);
    expect(r.status).toBe(200);
    expect(r.body.sessoes[0].sessionId).toBe(A);
    expect(r.body.precos.estimativa).toBe(true);
    expect(r.body.precos.data).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('fora da lista ou id inválido: 404, sem ler nada', async () => {
    expect((await get(`/api/consumo?sessionId=${C}`)).status).toBe(404);
    expect((await get('/api/consumo?sessionId=../../etc')).status).toBe(404);
    expect(pedidos).toEqual([]);
  });

  it('sem sessionId: só as sessões que a sala mostra', async () => {
    const r = await get('/api/consumo');
    expect(r.body.sessoes.map((d: ConsumoDetalhe) => d.sessionId)).toEqual([A]);
  });

  it('Host de fora: recusado', async () => {
    expect((await get(`/api/consumo?sessionId=${A}`, 'evil.example:80')).status).toBe(403);
  });

  it('o snapshot leva o resumo só de quem tem ponte', async () => {
    const list = (await get('/api/sessions')).body as SessionInfo[];
    expect(list.map((s) => s.id)).toEqual([A]);
    expect(list[0].consumo).toEqual({ hoje: 10, contexto: 1234 });
  });
});

describe('medida do mod chega ao telão', () => {
  it('POST /api/ponte/medida vira medida no snapshot, e a sala tira dela os limites e o contexto', async () => {
    const r = await get('/api/ponte/medida', undefined, {
      sessionId: A,
      rateLimits: [
        { kind: 'five_hour', percentUsed: 63, resetsAt: '2026-11-30T21:40:00.000Z' },
        { kind: 'seven_day', percentUsed: 41, resetsAt: '2026-12-07T12:00:00.000Z' },
      ],
      context: { used: 142_000, total: 200_000, pct: 71 },
      model: 'claude-opus-5-5',
      measuredAt: 1_796_000_000_000,
    });
    expect(r.status).toBe(200);
    const list = (await get('/api/sessions')).body as SessionInfo[];
    const p = planoDaSala(list);
    expect(p?.cinco?.percentUsed).toBe(63);
    expect(p?.semana?.percentUsed).toBe(41);
    expect(contextoDe(list[0])).toMatchObject({ usado: 142_000, total: 200_000, pct: 71, fonte: 'mod' });
    // o resumo de tokens continua junto
    expect(list[0].consumo).toEqual({ hoje: 10, contexto: 1234 });
  });
});
