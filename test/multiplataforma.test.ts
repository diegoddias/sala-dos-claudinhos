// Windows, macOS e Linux: o link do app, a janela de pastas, os caminhos POSIX e a conversa nova pelo
// terminal (Linux sem app desktop). O sistema e os comandos são de mentira: nada abre de verdade.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { abrirLink, aspasSh, comandoAbrirLink, comandoTerminal, linkClaudeTemDono, modoNova } from '../server/plataforma.ts';
import { escolherPasta, janelasDoSistema, lerEscolha, SemJanelaDePastas, type Janela, type Rodar, type Saida } from '../server/escolherPasta.ts';
import { acharNova, mesmaPasta, nasceuNaPasta, novoPedido, pastasConhecidas, urlNova, validarPasta, type FsPasta } from '../server/nova.ts';
import { createApp, type StoreLike } from '../server/app.ts';
import { Ponte } from '../server/ponte.ts';
import { Allowlist, readAllowlist } from '../server/allowlist.ts';
import { DEFAULT_CONFIG, type SessionInfo } from '../shared/types.ts';
import { nomeDaJanela, textosNova } from '../web/src/ui/nova.ts';
import { desktopSessionRoots, pastaDosApps } from '../server/files.ts';

const BS = String.fromCharCode(92);
const T0 = Date.parse('2026-12-01T12:00:00Z');
const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const N = 'dddddddd-4444-4444-8444-444444444444';
const info = (id: string, cwd: string | undefined, lastActivity: number): SessionInfo => ({
  id, projectSlug: '-Users-ana-proj', cwd, title: 't', titleSource: 'desktop', state: 'PARADO', stateReason: '', lastActivity,
  subagents: [], archived: false, costume: 'gorro', filesTouched: [],
});

describe('abrir o link claude://', () => {
  const url = urlNova('/Users/ana/proj', 'oi');
  it('cada sistema com o seu programa, o link como um argumento só', () => {
    expect(comandoAbrirLink(url, 'win32')).toEqual(['rundll32.exe', ['url.dll,FileProtocolHandler', url]]);
    expect(comandoAbrirLink(url, 'darwin')).toEqual(['open', [url]]);
    expect(comandoAbrirLink(url, 'linux')).toEqual(['xdg-open', [url]]);
  });
  it('só o link da conversa nova sai; outro é recusado antes de rodar qualquer coisa', () => {
    const rodou: Array<[string, string[]]> = [];
    const exec = (c: string, a: string[], cb: (e: Error | null) => void) => {
      rodou.push([c, a]);
      cb(null);
    };
    abrirLink(url, 'darwin', exec);
    expect(rodou).toEqual([['open', [url]]]);
    expect(() => abrirLink('https://exemplo.com', 'darwin', exec)).toThrow();
    expect(() => abrirLink('claude://code/new?folder=a b', 'linux', exec)).toThrow();
    expect(rodou).toHaveLength(1);
  });
  it('Windows e macOS: o app registra o protocolo; Linux pergunta ao xdg-mime', () => {
    const nunca = () => {
      throw new Error('não devia consultar');
    };
    expect(linkClaudeTemDono('win32', nunca)).toBe(true);
    expect(linkClaudeTemDono('darwin', nunca)).toBe(true);
    const pediu: string[][] = [];
    expect(
      linkClaudeTemDono('linux', (c, a) => {
        pediu.push([c, ...a]);
        return 'claude-desktop.desktop\n';
      }),
    ).toBe(true);
    expect(pediu).toEqual([['xdg-mime', 'query', 'default', 'x-scheme-handler/claude']]);
    expect(linkClaudeTemDono('linux', () => '\n')).toBe(false);
    expect(linkClaudeTemDono('linux', nunca)).toBe(false);
  });
  it('modo da conversa nova: app, terminal ou desligada', () => {
    expect(modoNova(true, 'win32')).toBe('app');
    expect(modoNova(true, 'darwin')).toBe('app');
    expect(modoNova(true, 'linux', () => '')).toBe('terminal');
    expect(modoNova(true, 'linux', () => 'claude.desktop')).toBe('app');
    expect(modoNova(false, 'win32')).toBe('desligada');
  });
  it('comando do terminal com a pasta entre aspas simples (até com aspas dentro)', () => {
    expect(comandoTerminal('/home/ana/meu projeto')).toBe(`cd '/home/ana/meu projeto' && claude`);
    expect(aspasSh(`/home/o'brien`)).toBe(`'/home/o'\\''brien'`);
  });
});

/** Um programa de mentira por nome: devolve a saída pedida (ou fica aberto até ser morto). */
function rodarFalso(respostas: Record<string, Partial<Saida> | 'pendurado'>) {
  const rodados: Janela[] = [];
  const mortos: string[] = [];
  const rodar: Rodar = (j) => {
    rodados.push(j);
    const r = respostas[j.cmd];
    if (r === 'pendurado') {
      let soltar: (s: Saida) => void = () => {};
      const saida = new Promise<Saida>((res) => (soltar = res));
      return {
        kill: () => {
          mortos.push(j.cmd);
          soltar({ codigo: null, stdout: '', stderr: '', naoExiste: false });
        },
        saida,
      };
    }
    const s: Saida = r ? { codigo: 0, stdout: '', stderr: '', naoExiste: false, ...r } : { codigo: null, stdout: '', stderr: '', naoExiste: true };
    return { kill: () => mortos.push(j.cmd), saida: Promise.resolve(s) };
  };
  return { rodar, rodados, mortos };
}

describe('janela de pastas', () => {
  it('Windows: o PowerShell de sempre (STA, sem console), vazio = cancelou', async () => {
    const [j] = janelasDoSistema('win32');
    expect(j!.cmd).toBe('powershell.exe');
    expect(j!.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-STA']);
    expect(j!.windowsHide).toBe(true);
    expect(await escolherPasta('win32', rodarFalso({ 'powershell.exe': { stdout: '﻿C:' + BS + 'Github' + BS + 'x\r\n' } }).rodar)).toBe('C:' + BS + 'Github' + BS + 'x');
    expect(await escolherPasta('win32', rodarFalso({ 'powershell.exe': { stdout: '' } }).rodar)).toBeNull();
    await expect(escolherPasta('win32', rodarFalso({ 'powershell.exe': { codigo: 1 } }).rodar)).rejects.toThrow('não abriu');
    // sem o PowerShell é falha, não "falta janela"
    await expect(escolherPasta('win32', rodarFalso({}).rodar)).rejects.not.toBeInstanceOf(SemJanelaDePastas);
  });
  it('macOS: osascript com choose folder; a barra do fim sai; cancelar (1 / -128) = null', async () => {
    const [j] = janelasDoSistema('darwin');
    expect(j!.cmd).toBe('osascript');
    expect(j!.args.join(' ')).toContain('POSIX path of (choose folder with prompt "Pasta da conversa nova")');
    expect(await escolherPasta('darwin', rodarFalso({ osascript: { stdout: '/Users/ana/meu projeto/\n' } }).rodar)).toBe('/Users/ana/meu projeto');
    expect(await escolherPasta('darwin', rodarFalso({ osascript: { codigo: 1, stderr: '0:59: execution error: User canceled. (-128)' } }).rodar)).toBeNull();
    await expect(escolherPasta('darwin', rodarFalso({ osascript: { codigo: 2, stderr: 'syntax error' } }).rodar)).rejects.toThrow('não abriu');
  });
  it('Linux: zenity; sem ele, kdialog; sem os dois, SemJanelaDePastas', async () => {
    let f = rodarFalso({ zenity: { stdout: '/home/ana/proj\n' } });
    expect(await escolherPasta('linux', f.rodar)).toBe('/home/ana/proj');
    expect(f.rodados.map((j) => j.cmd)).toEqual(['zenity']);
    expect(f.rodados[0]!.args).toContain('--directory');

    f = rodarFalso({ kdialog: { stdout: '/home/ana/outro\n' } });
    expect(await escolherPasta('linux', f.rodar)).toBe('/home/ana/outro');
    expect(f.rodados.map((j) => j.cmd)).toEqual(['zenity', 'kdialog']);
    expect(f.rodados[1]!.args[0]).toBe('--getexistingdirectory');

    // cancelar no zenity não abre o kdialog
    f = rodarFalso({ zenity: { codigo: 1 }, kdialog: { stdout: '/x' } });
    expect(await escolherPasta('linux', f.rodar)).toBeNull();
    expect(f.rodados).toHaveLength(1);

    const erro = await escolherPasta('linux', rodarFalso({}).rodar).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(SemJanelaDePastas);
    expect((erro as Error).name).toBe('SemJanelaDePastas');
  });
  it('um clique novo fecha a janela anterior, que resolve null', async () => {
    const f1 = rodarFalso({ osascript: 'pendurado' });
    const primeira = escolherPasta('darwin', f1.rodar);
    const segunda = escolherPasta('darwin', rodarFalso({ osascript: { stdout: '/Users/ana/b/' } }).rodar);
    expect(await primeira).toBeNull();
    expect(f1.mortos).toEqual(['osascript']);
    expect(await segunda).toBe('/Users/ana/b');
  });
  it('lerEscolha: raiz e caminho do Windows ficam como estão', () => {
    expect(lerEscolha('/\n')).toBe('/');
    expect(lerEscolha('C:' + BS)).toBe('C:' + BS);
    expect(lerEscolha('  ')).toBeNull();
  });
});

/** Disco POSIX de mentira (no Linux a caixa conta; no macOS não). */
function fsPosix(pastas: Record<string, string>, sistema: 'darwin' | 'linux'): FsPasta {
  const achar = (p: string) => Object.keys(pastas).find((k) => mesmaPasta(k, p, sistema));
  return {
    isDir: (p) => {
      if (!achar(p)) throw new Error('ENOENT');
      return true;
    },
    realpath: (p) => pastas[achar(p) ?? ''] ?? (() => { throw new Error('ENOENT'); })(),
  };
}

describe('caminhos POSIX (macOS e Linux)', () => {
  it('validarPasta: caminho absoluto com /, nada de relativo, de disco do Windows nem de rede', () => {
    const mac = fsPosix({ '/Users/ana/proj': '/Users/ana/proj' }, 'darwin');
    expect(validarPasta('/Users/ana/proj/', mac, 'darwin')).toEqual({ ok: true, pasta: '/Users/ana/proj' });
    expect(validarPasta('/users/ANA/proj', mac, 'darwin')).toEqual({ ok: true, pasta: '/Users/ana/proj' });
    expect(validarPasta('proj', mac, 'darwin')).toEqual({ ok: false, erro: 'use o caminho completo (ex.: /Users/voce/projeto)' });
    expect(validarPasta('C:' + BS + 'x', mac, 'darwin').ok).toBe(false);
    expect(validarPasta('//servidor/share', mac, 'darwin').ok).toBe(false);
    const lin = fsPosix({ '/home/ana/proj': '/home/ana/proj' }, 'linux');
    expect(validarPasta('/home/ana/proj', lin, 'linux')).toEqual({ ok: true, pasta: '/home/ana/proj' });
    expect(validarPasta('/home/ana/PROJ', lin, 'linux')).toEqual({ ok: false, erro: 'pasta não encontrada' });
    expect(validarPasta('~/proj', lin, 'linux')).toEqual({ ok: false, erro: 'use o caminho completo (ex.: /home/voce/projeto)' });
  });
  it('mesmaPasta: macOS sem caixa, Linux exata, barra do fim não conta', () => {
    expect(mesmaPasta('/Users/ana/Proj/', '/users/ana/proj', 'darwin')).toBe(true);
    expect(mesmaPasta('/home/ana/Proj', '/home/ana/proj', 'linux')).toBe(false);
    expect(mesmaPasta('/home/ana/proj/', '/home/ana/proj', 'linux')).toBe(true);
    expect(mesmaPasta('/', '/', 'linux')).toBe(true);
    // a barra invertida é um caractere comum no POSIX, não separador
    expect(mesmaPasta('/home/a' + BS + 'b', '/home/a/b', 'linux')).toBe(false);
  });
  it('nasceuNaPasta aceita <pasta>/.claude/worktrees/<nome>', () => {
    expect(nasceuNaPasta('/Users/ana/proj/.claude/worktrees/proj-6d5b', '/Users/ana/proj', 'darwin')).toBe(true);
    expect(nasceuNaPasta('/users/ana/PROJ/.claude/worktrees/x', '/Users/ana/proj', 'darwin')).toBe(true);
    expect(nasceuNaPasta('/home/ana/proj/.claude/worktrees/x', '/home/ana/proj', 'linux')).toBe(true);
    expect(nasceuNaPasta('/home/ana/proj/.claude/worktrees/x/sub', '/home/ana/proj', 'linux')).toBe(false);
    expect(nasceuNaPasta('/home/ana/outro/.claude/worktrees/x', '/home/ana/proj', 'linux')).toBe(false);
    expect(nasceuNaPasta('/home/ana/proj/sub', '/home/ana/proj', 'linux')).toBe(false);
  });
  it('pastasConhecidas e acharNova com caminhos do macOS', () => {
    const snap = [info(A, '/Users/ana/proj', T0 - 5000), info(N, '/Users/ana/Proj/', T0)];
    expect(pastasConhecidas(snap, 'darwin')).toEqual([{ pasta: '/Users/ana/Proj/', lastActivity: T0 }]);
    expect(pastasConhecidas(snap, 'linux')).toHaveLength(2);
    const p = novoPedido('/Users/ana/proj', undefined, [info(A, '/Users/ana/proj', T0 - 5000)], T0 - 1);
    if (!p.ok) throw new Error('pedido');
    expect(acharNova(p.pedido, [info(N, '/Users/ana/proj/.claude/worktrees/w', T0)], new Map(), () => undefined, 'darwin')?.id).toBe(N);
  });
  it('o link codifica o caminho POSIX inteiro', () => {
    expect(urlNova('/Users/ana/meu projeto')).toBe('claude://code/new?folder=%2FUsers%2Fana%2Fmeu%20projeto');
  });
});

describe('textos da aba Conversa nova', () => {
  it('a janela com o nome de cada sistema', () => {
    expect(nomeDaJanela('win32')).toBe('Escolher a pasta no Explorer');
    expect(nomeDaJanela('darwin')).toBe('Escolher a pasta no Finder');
    expect(nomeDaJanela('linux')).toBe('Escolher a pasta numa janela');
  });
  it('pelo app (como sempre) e pelo terminal', () => {
    expect(textosNova('app').botao).toBe('Abrir no app');
    expect(textosNova('terminal').botao).toBe('Esperar a conversa');
    expect(textosNova('terminal').intro).toContain('rode claude');
  });
});

describe('Linux sem app desktop: a conversa nova pelo terminal', () => {
  const TOKEN = 'e'.repeat(64);
  let server: Server;
  let port: number;
  let app: ReturnType<typeof createApp>;
  let file: string;
  let snap: SessionInfo[];
  const agora = T0;
  const store: StoreLike = { getSnapshot: () => snap, getMessages: () => [], has: (id) => snap.some((s) => s.id === id), criadaEm: () => undefined };
  const fs = fsPosix({ '/home/ana/proj': '/home/ana/proj' }, 'linux');

  const call = (path: string, post?: unknown) =>
    new Promise<{ status: number; body: any }>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${port}`, 'x-sala': '1', 'x-sala-token': TOKEN };
      if (post !== undefined) headers['content-type'] = 'application/json';
      const req = request({ host: '127.0.0.1', port, path, method: post === undefined ? 'GET' : 'POST', headers }, (res) => {
        let t = '';
        res.on('data', (c) => (t += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: t ? JSON.parse(t) : null }));
      });
      req.on('error', reject);
      req.end(post === undefined ? undefined : JSON.stringify(post));
    });

  const montar = (extra: Partial<Parameters<typeof createApp>[0]> = {}) => {
    app?.close();
    app = createApp({
      host: '127.0.0.1', port, token: TOKEN, store, ponte: new Ponte(), allowlist: new Allowlist(file, 0),
      loadConfig: () => DEFAULT_CONFIG, saveConfig: () => {}, allowlistFile: file, fsPasta: fs, agora: () => agora,
      plataforma: 'linux', novaPeloTerminal: true, versao: '1.0.0', ...extra,
    });
  };

  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sala-multi-'));
    file = join(dir, 'ponte-sessoes.json');
    writeFileSync(file, JSON.stringify({ sessoes: [] }));
    snap = [];
    server = createServer((req, res) => void app.handler(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
    montar();
  });
  afterEach(async () => {
    app.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('/api/versao diz o modo e o sistema', async () => {
    const b = (await call('/api/versao')).body;
    expect(b).toMatchObject({ plataforma: 'linux', conversaNova: false, modoNova: 'terminal', escolherPasta: false });
  });

  it('o pedido não abre nada, traz o comando, e a sessão que nascer na pasta entra', async () => {
    const r = await call('/api/ponte/nova', { pasta: '/home/ana/proj', nome: 'proj' });
    expect(r.status).toBe(200);
    expect(r.body.pedido).toMatchObject({ pasta: '/home/ana/proj', modo: 'terminal', comando: `cd '/home/ana/proj' && claude` });
    snap = [info(N, '/home/ana/proj', T0 + 1000)];
    app.tick();
    expect(readAllowlist(file)).toEqual([{ id: N, nome: 'proj' }]);
  });

  it('caminho relativo ou com outra caixa (Linux): 400', async () => {
    expect((await call('/api/ponte/nova', { pasta: 'proj' })).status).toBe(400);
    expect((await call('/api/ponte/nova', { pasta: '/home/ana/PROJ' })).status).toBe(400);
  });

  it('sem zenity nem kdialog: 503 com o aviso para digitar o caminho', async () => {
    montar({ escolherPasta: () => Promise.reject(new SemJanelaDePastas()) });
    const r = await call('/api/ponte/escolher-pasta', {});
    expect(r.status).toBe(503);
    expect(r.body.erro).toContain('digite o caminho');
  });

  it('com o app (link tem dono): abre o link, sem modo terminal', async () => {
    const abertos: string[] = [];
    montar({ novaPeloTerminal: undefined, abrirLink: (u) => void abertos.push(u) });
    const r = await call('/api/ponte/nova', { pasta: '/home/ana/proj' });
    expect(r.body.pedido.modo).toBeUndefined();
    expect(abertos[0]).toMatch(/^claude:\/\/code\/new\?folder=%2Fhome%2Fana%2Fproj&q=/);
    expect((await call('/api/versao')).body.modoNova).toBe('app');
  });
});

describe('o índice do app desktop em cada sistema', () => {
  it('Windows: %APPDATA%; macOS: ~/Library/Application Support; Linux: $XDG_CONFIG_HOME ou ~/.config', () => {
    expect(pastaDosApps('win32', { APPDATA: 'C:/Users/ana/AppData/Roaming' }, 'C:/Users/ana')).toBe('C:/Users/ana/AppData/Roaming');
    expect(pastaDosApps('win32', {}, 'C:/Users/ana')).toBeUndefined();
    expect(pastaDosApps('darwin', {}, '/Users/ana')).toBe('/Users/ana/Library/Application Support');
    expect(pastaDosApps('linux', {}, '/home/ana')).toBe('/home/ana/.config');
    expect(pastaDosApps('linux', { XDG_CONFIG_HOME: '/cfg' }, '/home/ana')).toBe('/cfg');
  });
  it('acha as pastas Claude*/claude-code-sessions dentro da pasta dos apps', () => {
    const base = mkdtempSync(join(tmpdir(), 'sala-apps-'));
    mkdirSync(join(base, 'Claude', 'claude-code-sessions'), { recursive: true });
    mkdirSync(join(base, 'Claude-3p', 'claude-code-sessions'), { recursive: true });
    mkdirSync(join(base, 'Outro', 'claude-code-sessions'), { recursive: true });
    mkdirSync(join(base, 'ClaudeSem'), { recursive: true });
    expect(desktopSessionRoots(base).map((p) => basename(dirname(p))).sort()).toEqual(['Claude', 'Claude-3p']);
    expect(desktopSessionRoots('')).toEqual([]);
  });
});
