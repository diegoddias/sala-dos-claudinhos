// GET /api/versao, POST /api/ponte/desligar e as regras do iniciador do plugin (sem subir processo).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG } from '../shared/types.ts';
import { VERSAO, compararVersoes } from '../server/versao.ts';
import { interpretarVersao, lerArgs, mensagemDoEstado, sondar } from '../server/iniciar.ts';

const TOKEN = 'd'.repeat(64);
const store: StoreLike = { getSnapshot: () => [], getMessages: () => [], has: () => false };

let server: Server;
let port: number;
let app: ReturnType<typeof createApp>;
let desligou = 0;

const pedir = (path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new Promise<{ status: number; body: any }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: { host: `127.0.0.1:${port}`, ...o.headers } }, (res) => {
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
    req.end(o.body);
  });

beforeEach(async () => {
  desligou = 0;
  const dir = mkdtempSync(join(tmpdir(), 'sala-versao-'));
  const file = join(dir, 'ponte-sessoes.json');
  writeFileSync(file, JSON.stringify({ sessoes: [] }));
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
    versao: '9.8.7',
    desligar: () => desligou++,
  });
});

afterEach(async () => {
  app.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('GET /api/versao', () => {
  it('responde nome, versão e o que funciona neste PC, sem token', async () => {
    const r = await pedir('/api/versao');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ nome: 'sala-dos-claudinhos', versao: '9.8.7', plataforma: process.platform, conversaNova: false, modoNova: 'desligada', escolherPasta: false });
  });

  it('com Host de fora, recusa (DNS rebinding)', async () => {
    const r = await pedir('/api/versao', { headers: { host: 'malvado.example:80' } });
    expect(r.status).toBe(403);
  });

  it('o iniciador reconhece a sala pela resposta', async () => {
    expect(await sondar(port)).toEqual({ tipo: 'sala', versao: '9.8.7' });
  });
});

describe('POST /api/ponte/desligar', () => {
  const escrita = { 'x-sala': '1', 'content-type': 'application/json' };

  it('sem token não desliga', async () => {
    const r = await pedir('/api/ponte/desligar', { method: 'POST', headers: escrita, body: '{}' });
    expect(r.status).toBe(401);
    await new Promise((res) => setTimeout(res, 100));
    expect(desligou).toBe(0);
  });

  it('com token, de outra origem, não desliga', async () => {
    const r = await pedir('/api/ponte/desligar', { method: 'POST', headers: { ...escrita, 'x-sala-token': TOKEN, origin: 'https://malvado.example' }, body: '{}' });
    expect(r.status).toBe(403);
    expect(desligou).toBe(0);
  });

  it('com token, responde e desliga logo depois', async () => {
    const r = await pedir('/api/ponte/desligar', { method: 'POST', headers: { ...escrita, 'x-sala-token': TOKEN }, body: '{}' });
    expect(r.status).toBe(200);
    await new Promise((res) => setTimeout(res, 150));
    expect(desligou).toBe(1);
  });
});

describe('iniciador', () => {
  it('lerArgs: ação, porta, sessão, apelido e json', () => {
    expect(lerArgs(['reiniciar', '--porta', '4801', '--json'])).toEqual({ acao: 'reiniciar', porta: 4801, json: true });
    const s = lerArgs(['--sessao', 'AAAAAAAA-1111-4111-8111-111111111111', '--nome', 'time']);
    expect(s).toMatchObject({ acao: 'subir', sessao: 'aaaaaaaa-1111-4111-8111-111111111111', nome: 'time' });
    expect(lerArgs(['--porta', '80']).erro).toContain('porta');
    expect(lerArgs(['--sessao', '../../x']).erro).toContain('id');
  });

  it('interpretarVersao: sala, sala de antes do /api/versao e outro programa', async () => {
    expect(await interpretarVersao(200, { nome: 'sala-dos-claudinhos', versao: '1.0.0' }, async () => false)).toEqual({ tipo: 'sala', versao: '1.0.0' });
    expect(await interpretarVersao(404, { erro: 'rota desconhecida' }, async () => true)).toEqual({ tipo: 'sala-antiga' });
    expect(await interpretarVersao(404, { erro: 'rota desconhecida' }, async () => false)).toEqual({ tipo: 'outro' });
    expect(await interpretarVersao(200, { ola: 1 }, async () => true)).toEqual({ tipo: 'outro' });
  });

  it('mensagemDoEstado: mais velha oferece reiniciar; igual ou mais nova só dá o endereço', () => {
    const velha = mensagemDoEstado({ tipo: 'sala', versao: '0.0.1' }, 4777);
    expect(velha.estado).toBe('antiga');
    expect(velha.mensagem).toContain('/sala-dos-claudinhos reiniciar');
    const igual = mensagemDoEstado({ tipo: 'sala', versao: VERSAO }, 4777);
    expect(igual).toMatchObject({ ok: true, estado: 'no-ar', url: 'http://localhost:4777' });
    expect(mensagemDoEstado({ tipo: 'sala', versao: VERSAO }, 4777, true).estado).toBe('subiu');
    expect(mensagemDoEstado({ tipo: 'sala-antiga' }, 4777).estado).toBe('antiga');
    expect(mensagemDoEstado({ tipo: 'outro' }, 4790)).toMatchObject({ ok: false, estado: 'ocupada' });
  });

  it('porta sem ninguém: nao-responde', async () => {
    const livre = await new Promise<number>((r) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = (s.address() as AddressInfo).port;
        s.close(() => r(p));
      });
    });
    expect(await sondar(livre, 500)).toEqual({ tipo: 'nao-responde' });
  });

  it('compararVersoes', () => {
    expect(compararVersoes('0.2.0', '0.10.0')).toBeLessThan(0);
    expect(compararVersoes('1.0.0', '1.0.0')).toBe(0);
    expect(compararVersoes('1.2', '1.1.9')).toBeGreaterThan(0);
  });
});
