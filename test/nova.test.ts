// "Conversa nova": validação da pasta, o link claude://code/new, a detecção da sessão que nasceu do
// pedido e as rotas (mesma segurança das outras escritas). Nada abre o app de verdade.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist, readAllowlist } from '../server/allowlist.ts';
import { nasceuNaPasta, validarPrimeira, PRIMEIRA_PADRAO, acharNova, mesmaPasta, novoPedido, pastasConhecidas, urlNova, validarPasta, NOVA_EXPIRA_MS, type FsPasta, type PedidoNova } from '../server/nova.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';

const BS = String.fromCharCode(92); // barra invertida, sem depender de escape
const win = (...partes: string[]) => partes.join(BS);
const PASTA = win('C:', 'Github', 'projeto');

/** Disco de mentira: só estas pastas existem; realpath devolve a grafia "de verdade". */
function fsFalso(pastas: Record<string, string>, arquivos: string[] = []): FsPasta {
  const achar = (p: string) => Object.keys(pastas).find((k) => mesmaPasta(k, p, true));
  return {
    isDir: (p) => {
      if (arquivos.some((a) => mesmaPasta(a, p, true))) return false;
      if (!achar(p)) throw new Error('ENOENT');
      return true;
    },
    realpath: (p) => {
      const k = achar(p);
      if (!k) throw new Error('ENOENT');
      return pastas[k];
    },
  };
}

const T0 = Date.parse('2026-12-01T12:00:00Z');
const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-2222-4222-8222-222222222222';
const C = 'cccccccc-3333-4333-8333-333333333333';
const info = (id: string, cwd: string | undefined, lastActivity: number, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id, projectSlug: 'C--p', cwd, title: `Título ${id.slice(0, 4)}`, titleSource: 'desktop', state: 'PARADO', stateReason: '', lastActivity,
  subagents: [], archived: false, costume: 'gorro', filesTouched: [], ...extra,
});

describe('validarPasta', () => {
  const fs = fsFalso({ [PASTA]: PASTA, [win('C:', 'Com Espaço')]: win('C:', 'Com Espaço') }, [win('C:', 'arquivo.txt')]);
  it('pasta que existe: normalizada pelo realpath', () => {
    expect(validarPasta(win('c:', 'github', 'projeto'), fs, true)).toEqual({ ok: true, pasta: PASTA });
    expect(validarPasta(`  "${PASTA}"  `, fs, true)).toEqual({ ok: true, pasta: PASTA });
    expect(validarPasta('C:/Github/projeto/', fs, true)).toEqual({ ok: true, pasta: PASTA });
  });
  it('recusa o resto', () => {
    const erro = (v: unknown) => validarPasta(v, fs, true).ok;
    expect(erro(undefined)).toBe(false);
    expect(erro(42)).toBe(false);
    expect(erro('   ')).toBe(false);
    expect(erro('Github' + BS + 'projeto')).toBe(false); // relativo
    expect(erro(BS + 'Github')).toBe(false); // sem letra do disco
    expect(erro(BS + BS + 'servidor' + BS + 'share')).toBe(false); // UNC
    expect(erro('//servidor/share')).toBe(false);
    expect(erro(PASTA + '\n')).toBe(false);
    expect(erro(PASTA + '\u202e')).toBe(false);
    expect(erro('C:' + BS + 'x'.repeat(1100))).toBe(false);
    expect(erro(win('C:', 'nao-existe'))).toBe(false);
    expect(erro(win('C:', 'arquivo.txt'))).toBe(false);
  });
  it('realpath que vira pasta de rede: recusa', () => {
    const rede = fsFalso({ ['Z:' + BS + 'x']: BS + BS + 'nas' + BS + 'x' });
    expect(validarPasta('Z:' + BS + 'x', rede, true)).toMatchObject({ ok: false });
  });
  it('no disco de verdade: a pasta temporária vale, um arquivo não', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-nova-pasta-'));
    writeFileSync(join(dir, 'a.txt'), 'x');
    expect(validarPasta(dir)).toMatchObject({ ok: true });
    expect(validarPasta(join(dir, 'a.txt'))).toMatchObject({ ok: false });
    expect(validarPasta(join(dir, 'nao-existe'))).toMatchObject({ ok: false });
  });
});

describe('primeira mensagem', () => {
  it('vazia ou ausente vira a padrão; texto vai no q do link', () => {
    expect(validarPrimeira(undefined)).toEqual({ ok: true, texto: PRIMEIRA_PADRAO });
    expect(validarPrimeira('   ')).toEqual({ ok: true, texto: PRIMEIRA_PADRAO });
    expect(validarPrimeira('linha 1\r\nlinha 2')).toEqual({ ok: true, texto: 'linha 1\nlinha 2' });
    expect(validarPrimeira('a\u0007b').ok).toBe(false);
    expect(validarPrimeira('x'.repeat(2001)).ok).toBe(false);
    expect(validarPrimeira(3).ok).toBe(false);
    expect(urlNova(PASTA, 'Oi & tchau?')).toBe('claude://code/new?folder=C%3A%5CGithub%5Cprojeto&q=Oi%20%26%20tchau%3F');
  });
});

describe('urlNova', () => {
  it('codifica a pasta inteira (barras invertidas, espaços, acentos, dois-pontos)', () => {
    expect(urlNova(PASTA)).toBe('claude://code/new?folder=C%3A%5CGithub%5Cprojeto');
    expect(urlNova(win('C:', 'Meus Projetos', 'ação & cia'))).toBe('claude://code/new?folder=C%3A%5CMeus%20Projetos%5Ca%C3%A7%C3%A3o%20%26%20cia');
    expect(decodeURIComponent(urlNova(win('C:', 'x#y?z')).split('folder=')[1])).toBe(win('C:', 'x#y?z'));
  });
});

describe('nasceuNaPasta', () => {
  it('a própria pasta ou uma cópia de trabalho do app dentro dela; nada além disso', () => {
    expect(nasceuNaPasta(PASTA, PASTA, true)).toBe(true);
    expect(nasceuNaPasta(win('C:', 'Github', 'projeto', '.claude', 'worktrees', 'projeto-6d5b4e'), PASTA, true)).toBe(true);
    expect(nasceuNaPasta('c:/github/PROJETO/.claude/worktrees/x', PASTA, true)).toBe(true);
    expect(nasceuNaPasta(win('C:', 'Github', 'projeto', '.claude', 'worktrees', 'x', 'sub'), PASTA, true)).toBe(false);
    expect(nasceuNaPasta(win('C:', 'Github', 'projeto', '.claude', 'worktrees') + BS, PASTA, true)).toBe(false);
    expect(nasceuNaPasta(win('C:', 'Github', 'outro', '.claude', 'worktrees', 'x'), PASTA, true)).toBe(false);
    expect(nasceuNaPasta(win('C:', 'Github', 'projeto', 'sub'), PASTA, true)).toBe(false);
    expect(nasceuNaPasta(undefined, PASTA, true)).toBe(false);
  });
});

describe('mesmaPasta e pastasConhecidas', () => {
  it('Windows: sem caixa, barra de qualquer tipo, sem barra no fim', () => {
    expect(mesmaPasta(PASTA, 'c:/github/PROJETO/', true)).toBe(true);
    expect(mesmaPasta(PASTA + BS, PASTA, true)).toBe(true);
    expect(mesmaPasta(PASTA, PASTA + '2', true)).toBe(false);
    expect(mesmaPasta(PASTA, win('C:', 'Github'), true)).toBe(false);
    expect(mesmaPasta(undefined, PASTA, true)).toBe(false);
    expect(mesmaPasta('/home/a', '/home/A', false)).toBe(false);
  });
  it('pastas sem repetir, mais recentes primeiro, sem rede', () => {
    const snap = [
      info(A, PASTA, T0 - 5000),
      info(B, 'c:/github/projeto', T0),
      info(C, win('C:', 'outra'), T0 - 1000),
      info('dddddddd-4444-4444-8444-444444444444', undefined, T0),
      info('eeeeeeee-5555-4555-8555-555555555555', BS + BS + 'nas' + BS + 'x', T0),
    ];
    expect(pastasConhecidas(snap, true)).toEqual([
      { pasta: 'c:/github/projeto', lastActivity: T0 },
      { pasta: win('C:', 'outra'), lastActivity: T0 - 1000 },
    ]);
  });
});

describe('acharNova', () => {
  const antes = [info(A, PASTA, T0 - 60_000)];
  const pedido = (): PedidoNova => {
    const r = novoPedido(PASTA, 'Nova', antes, T0);
    if (!r.ok) throw new Error();
    return r.pedido;
  };
  const criada = (m: Record<string, number>) => (id: string) => m[id];

  it('casa: mesma pasta, nasceu depois, não existia nem está na lista', () => {
    const snap = [...antes, info(B, 'c:/github/projeto/', T0 + 5000)];
    expect(acharNova(pedido(), snap, new Map(), criada({ [B]: T0 + 4000 }), true)?.id).toBe(B);
  });
  it('não casa: outra pasta', () => {
    expect(acharNova(pedido(), [info(B, win('C:', 'Github', 'outro'), T0 + 5000)], new Map(), criada({ [B]: T0 + 1 }), true)).toBeNull();
  });
  it('não casa: criada antes do pedido, mesmo com atividade depois', () => {
    expect(acharNova(pedido(), [info(B, PASTA, T0 + 5000)], new Map(), criada({ [B]: T0 - 1 }), true)).toBeNull();
  });
  it('não casa: já existia no pedido (retomada) ou já está na lista', () => {
    expect(acharNova(pedido(), [info(A, PASTA, T0 + 5000)], new Map(), criada({ [A]: T0 + 1 }), true)).toBeNull();
    expect(acharNova(pedido(), [info(B, PASTA, T0 + 5000)], new Map([[B, undefined]]), criada({ [B]: T0 + 1 }), true)).toBeNull();
  });
  it('sem data de criação: vale a atividade', () => {
    expect(acharNova(pedido(), [info(B, PASTA, T0 + 1)], new Map(), () => undefined, true)?.id).toBe(B);
    expect(acharNova(pedido(), [info(B, PASTA, T0 - 1)], new Map(), () => undefined, true)).toBeNull();
  });
  it('duas novas na pasta: a primeira a nascer', () => {
    const snap = [info(C, PASTA, T0 + 9000), info(B, PASTA, T0 + 9000)];
    expect(acharNova(pedido(), snap, new Map(), criada({ [B]: T0 + 3000, [C]: T0 + 2000 }), true)?.id).toBe(C);
  });
  it('o pedido guarda nome validado e prazo de 15 min', () => {
    expect(pedido()).toMatchObject({ pasta: PASTA, nome: 'Nova', pedidoEm: T0, expiraEm: T0 + NOVA_EXPIRA_MS });
    expect(novoPedido(PASTA, 'a\u0007', [], T0).ok).toBe(false);
    expect(novoPedido(PASTA, 'x'.repeat(41), [], T0).ok).toBe(false);
  });
});

describe('rotas /api/ponte/pastas e /api/ponte/nova', () => {
  const TOKEN = 'f'.repeat(64);
  let server: Server;
  let port: number;
  let app: ReturnType<typeof createApp>;
  let file: string;
  let agora: number;
  let abertos: string[];
  let snap: SessionInfo[];
  let criadas: Record<string, number>;
  const fs = fsFalso({ [PASTA]: PASTA, [win('C:', 'Outra')]: win('C:', 'Outra') });
  const store: StoreLike = {
    getSnapshot: () => snap,
    getMessages: () => [],
    has: (id) => snap.some((s) => s.id === id),
    criadaEm: (id) => criadas[id],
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
    const dir = mkdtempSync(join(tmpdir(), 'sala-nova-rotas-'));
    file = join(dir, 'ponte-sessoes.json');
    writeFileSync(file, JSON.stringify({ sessoes: [{ id: A }] }));
    agora = T0;
    abertos = [];
    snap = [info(A, PASTA, T0 - 60_000), info(C, win('C:', 'Outra'), T0 - 1000)];
    criadas = {};
    server = createServer((req, res) => void app.handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
    app = createApp({
      host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(file, 60_000),
      loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, allowlistFile: file,
      abrirLink: (url) => void abertos.push(url), fsPasta: fs, agora: () => agora,
    });
  });
  afterEach(async () => {
    app.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('GET pastas: só as pastas, sem repetir', async () => {
    const r = await call('/api/ponte/pastas');
    expect(r.status).toBe(200);
    expect(r.body.pastas.map((p: { pasta: string }) => p.pasta)).toEqual([win('C:', 'Outra'), PASTA]);
  });

  it('segurança igual às outras escritas', async () => {
    expect((await call('/api/ponte/pastas', { sem: ['x-sala-token'] })).status).toBe(401);
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA }, sem: ['x-sala-token'] })).status).toBe(401);
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA }, sem: ['x-sala'] })).status).toBe(403);
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA }, headers: { host: 'evil.example:80' } })).status).toBe(403);
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA }, headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA }, headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    expect(abertos).toEqual([]);
  });

  it('pasta ou nome inválidos: 400 e nada abre', async () => {
    expect((await call('/api/ponte/nova', { post: { pasta: BS + BS + 'nas' + BS + 'x' } })).status).toBe(400);
    expect((await call('/api/ponte/nova', { post: { pasta: win('C:', 'nao-existe') } })).status).toBe(400);
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA, nome: 'a\nb' } })).status).toBe(400);
    expect(abertos).toEqual([]);
    expect((await call('/api/ponte/nova')).body).toEqual({});
  });

  it('abre o link, espera, e a sessão nova da pasta entra na lista com o nome', async () => {
    const r = await call('/api/ponte/nova', { post: { pasta: 'c:/github/projeto', nome: 'Nova' } });
    expect(r.status).toBe(200);
    expect(abertos).toEqual([urlNova(PASTA, PRIMEIRA_PADRAO)]);
    expect(r.body.pedido).toMatchObject({ pasta: PASTA, nome: 'Nova', pedidoEm: T0, expiraEm: T0 + NOVA_EXPIRA_MS });
    expect(JSON.stringify(r.body)).not.toContain(A); // os ids de antes não saem

    // aparece uma sessão antiga mexida e uma de outra pasta: nada muda
    agora = T0 + 30_000;
    snap = [info(A, PASTA, agora), info(C, win('C:', 'Outra'), agora), info(B, win('C:', 'Outra'), agora)];
    criadas = { [B]: T0 + 20_000 };
    app.tick();
    expect(readAllowlist(file)).toEqual([{ id: A }]);
    expect((await call('/api/ponte/nova')).body.pedido).toBeTruthy();

    // a primeira mensagem no app cria a sessão na pasta
    const N = 'dddddddd-4444-4444-8444-444444444444';
    snap = [...snap, info(N, PASTA + BS, agora)];
    criadas = { ...criadas, [N]: T0 + 25_000 };
    const e = (await call('/api/ponte/nova')).body;
    expect(e.pedido).toBeUndefined();
    expect(e.resultado).toEqual({ tipo: 'entrou', id: N, rotulo: 'Nova', em: agora });
    expect(readAllowlist(file)).toEqual([{ id: A }, { id: N, nome: 'Nova' }]);
    // o mod da conversa nova é aceito na hora (a lista recarregou)
    expect((await call('/api/ponte/registrar', { post: { sessionId: N } })).status).toBe(200);
  });

  it('expira em 15 min: descarta sem pôr nada', async () => {
    await call('/api/ponte/nova', { post: { pasta: PASTA } });
    agora = T0 + NOVA_EXPIRA_MS + 1;
    const N = 'dddddddd-4444-4444-8444-444444444444';
    snap = [...snap, info(N, PASTA, agora)];
    criadas = { [N]: agora };
    app.tick();
    expect((await call('/api/ponte/nova')).body).toEqual({ resultado: { tipo: 'expirou', em: agora } });
    expect(readAllowlist(file)).toEqual([{ id: A }]);
  });

  it('cancelar e pedido novo substituindo o anterior', async () => {
    await call('/api/ponte/nova', { post: { pasta: PASTA } });
    await call('/api/ponte/nova', { post: { pasta: win('C:', 'Outra') } });
    expect((await call('/api/ponte/nova')).body.pedido.pasta).toBe(win('C:', 'Outra'));
    expect((await call('/api/ponte/nova-cancelar', { post: {} })).body).toEqual({});
    const N = 'dddddddd-4444-4444-8444-444444444444';
    snap = [...snap, info(N, win('C:', 'Outra'), T0 + 1)];
    app.tick();
    expect(readAllowlist(file)).toEqual([{ id: A }]);
  });

  it('não abriu o app: 502 e sem pedido', async () => {
    app.close();
    app = createApp({
      host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(file, 0),
      loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, allowlistFile: file, fsPasta: fs, agora: () => agora,
      abrirLink: () => {
        throw new Error('sem app');
      },
    });
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA } })).status).toBe(502);
    expect((await call('/api/ponte/nova')).body).toEqual({});
  });

  it('sem abrirLink: 503', async () => {
    app.close();
    app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(file, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, allowlistFile: file });
    expect((await call('/api/ponte/nova', { post: { pasta: PASTA } })).status).toBe(503);
    expect(readFileSync(file, 'utf8')).toContain(A);
  });

  const comJanela = (escolherPasta: () => Promise<string | null>) => {
    app.close();
    app = createApp({
      host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(file, 0),
      loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, allowlistFile: file, fsPasta: fs, escolherPasta,
    });
  };

  it('escolher pasta: devolve a pasta validada, null quando cancela, 400 para pasta que não vale', async () => {
    comJanela(async () => PASTA);
    expect((await call('/api/ponte/escolher-pasta', { post: {} })).body).toEqual({ pasta: PASTA });
    comJanela(async () => null);
    expect((await call('/api/ponte/escolher-pasta', { post: {} })).body).toEqual({ pasta: null });
    comJanela(async () => '\\\\servidor\\x');
    expect((await call('/api/ponte/escolher-pasta', { post: {} })).status).toBe(400);
  });

  it('escolher pasta: janela que falha dá 502, sem a dependência 503, e pede x-sala', async () => {
    comJanela(async () => {
      throw new Error('x');
    });
    expect((await call('/api/ponte/escolher-pasta', { post: {} })).status).toBe(502);
    expect((await call('/api/ponte/escolher-pasta', { post: {}, sem: ['x-sala'] })).status).toBe(403);
    app.close();
    app = createApp({ host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(file, 0), loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {} });
    expect((await call('/api/ponte/escolher-pasta', { post: {} })).status).toBe(503);
  });
});
