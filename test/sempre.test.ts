// "Sempre no ar" no macOS (LaunchAgent) e no Linux (systemd do usuário), com o sistema de mentira:
// nenhum launchctl nem systemctl roda, nada é gravado fora da memória. E o iniciador: o servidor
// sobe desacoplado igual nos três sistemas.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ROTULO,
  UNIDADE,
  caminhoDaUnidade,
  caminhoDoPlist,
  desligarSempre,
  ligarSempre,
  nodeEstavel,
  plistDaVigia,
  registroDaVigia,
  unidadeDaVigia,
  type SistemaSempre,
} from '../server/sempre.ts';
import { opcoesDoServidor } from '../server/iniciar.ts';

const URL_SALA = 'http://localhost:4777';
const ORIGEM = '/plugin/servidor/vigia.mjs';

/** Um Mac ou um Linux de mentira: arquivos num Map, comandos anotados, códigos escolhidos por comando. */
function pc(plataforma: 'darwin' | 'linux', o: { codigos?: Record<string, number>; arquivos?: string[]; reais?: Record<string, string> } = {}) {
  const home = plataforma === 'darwin' ? '/Users/ana' : '/home/ana';
  const arquivos = new Map<string, string>([[ORIGEM, '// vigia'], ...(o.arquivos ?? []).map((a) => [a, 'antigo'] as [string, string])]);
  const rodados: string[] = [];
  const s: SistemaSempre = {
    plataforma,
    home,
    uid: 501,
    dirSala: `${home}/.sala-dos-claudinhos`,
    existe: (p) => arquivos.has(p),
    escrever: (p, t) => void arquivos.set(p, t),
    copiar: (de, para) => void arquivos.set(para, arquivos.get(de) ?? ''),
    apagar: (p) => void arquivos.delete(p),
    realpath: (p) => {
      const r = o.reais?.[p];
      if (r) return r;
      if (arquivos.has(p)) return p;
      throw new Error('ENOENT');
    },
    rodar: async (cmd, args) => {
      const linha = [cmd, ...args].join(' ');
      rodados.push(linha);
      const k = Object.keys(o.codigos ?? {}).find((c) => linha.startsWith(c));
      return { codigo: k ? o.codigos![k]! : 0, saida: '' };
    },
  };
  return { s, arquivos, rodados, home };
}

describe('macOS: LaunchAgent', () => {
  it('o plist: rótulo, node absoluto, vigia, RunAtLoad, KeepAlive e o log da sala', () => {
    const p = plistDaVigia({ node: '/opt/homebrew/bin/node', vigia: '/Users/ana/.sala-dos-claudinhos/vigia.mjs', dirSala: '/Users/ana/.sala-dos-claudinhos' });
    expect(p).toContain(`<string>${ROTULO}</string>`);
    expect(p).toMatch(/<key>ProgramArguments<\/key>\s*<array>\s*<string>\/opt\/homebrew\/bin\/node<\/string>\s*<string>\/Users\/ana\/\.sala-dos-claudinhos\/vigia\.mjs<\/string>/);
    expect(p).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
    expect(p).toMatch(/<key>KeepAlive<\/key>\s*<true\/>/);
    expect(p).toMatch(/<key>AbandonProcessGroup<\/key>\s*<true\/>/);
    expect(p).toContain('<key>StandardOutPath</key>\n  <string>/Users/ana/.sala-dos-claudinhos/sala.log</string>');
  });
  it('escapa o caminho no XML', () => {
    expect(plistDaVigia({ node: '/x/a&b<c>/node', vigia: '/v', dirSala: '/d' })).toContain('<string>/x/a&amp;b&lt;c&gt;/node</string>');
  });
  it('liga: copia a vigia, grava o plist em ~/Library/LaunchAgents e faz bootstrap', async () => {
    const { s, arquivos, rodados } = pc('darwin');
    const r = await ligarSempre(s, { node: '/opt/homebrew/bin/node', origemVigia: ORIGEM, url: URL_SALA });
    expect(r).toMatchObject({ ok: true, estado: 'sempre-ligado' });
    expect(r.mensagem).toContain('quando você entra no Mac');
    const plist = `/Users/ana/Library/LaunchAgents/${ROTULO}.plist`;
    expect(caminhoDoPlist('/Users/ana')).toBe(plist);
    expect(arquivos.get('/Users/ana/.sala-dos-claudinhos/vigia.mjs')).toBe('// vigia');
    expect(arquivos.get(plist)).toContain('<string>/opt/homebrew/bin/node</string>');
    expect(rodados).toEqual([`launchctl bootout gui/501/${ROTULO}`, `launchctl bootstrap gui/501 ${plist}`]);
  });
  it('bootstrap falhou: tenta launchctl load -w; os dois falharam, avisa', async () => {
    let m = pc('darwin', { codigos: { 'launchctl bootstrap': 5 } });
    expect((await ligarSempre(m.s, { node: '/usr/local/bin/node', origemVigia: ORIGEM, url: URL_SALA })).ok).toBe(true);
    expect(m.rodados.at(-1)).toBe(`launchctl load -w ${caminhoDoPlist('/Users/ana')}`);
    m = pc('darwin', { codigos: { 'launchctl bootstrap': 5, 'launchctl load': 1 } });
    const r = await ligarSempre(m.s, { node: '/usr/local/bin/node', origemVigia: ORIGEM, url: URL_SALA });
    expect(r).toMatchObject({ ok: false, estado: 'falhou' });
  });
  it('sem a vigia no plugin: falhou, sem mexer no launchd', async () => {
    const m = pc('darwin');
    m.arquivos.delete(ORIGEM);
    expect((await ligarSempre(m.s, { node: '/n', origemVigia: ORIGEM, url: URL_SALA })).estado).toBe('falhou');
    expect(m.rodados).toEqual([]);
  });
  it('desliga: bootout e apaga o plist; bootout falhou, usa unload', async () => {
    const plist = caminhoDoPlist('/Users/ana');
    let m = pc('darwin', { arquivos: [plist] });
    const r = await desligarSempre(m.s);
    expect(r).toMatchObject({ ok: true, estado: 'sempre-desligado' });
    expect(r.mensagem).toContain('não sobe mais sozinha quando você entra no Mac');
    expect(m.arquivos.has(plist)).toBe(false);
    expect(m.rodados).toEqual([`launchctl bootout gui/501/${ROTULO}`]);
    m = pc('darwin', { arquivos: [plist], codigos: { 'launchctl bootout': 3 } });
    await desligarSempre(m.s);
    expect(m.rodados.at(-1)).toBe(`launchctl unload -w ${plist}`);
    m = pc('darwin');
    expect((await desligarSempre(m.s)).mensagem).toContain('já estava desligado');
  });
});

describe('Linux: systemd do usuário', () => {
  it('a unidade: node absoluto, Restart=always, WantedBy=default.target, log da sala', () => {
    const u = unidadeDaVigia({ node: '/home/ana/.local/node/bin/node', vigia: '/home/ana/.sala-dos-claudinhos/vigia.mjs', dirSala: '/home/ana/.sala-dos-claudinhos' });
    expect(u).toContain('ExecStart="/home/ana/.local/node/bin/node" "/home/ana/.sala-dos-claudinhos/vigia.mjs"');
    expect(u).toContain('Restart=always');
    expect(u).toContain('KillMode=process');
    expect(u).toContain('WantedBy=default.target');
    expect(u).toContain('StandardOutput=append:/home/ana/.sala-dos-claudinhos/sala.log');
  });
  it('escapa aspas, barra invertida e % do systemd', () => {
    const u = unidadeDaVigia({ node: '/x/50%/no"de', vigia: '/v', dirSala: '/d' });
    expect(u).toContain('ExecStart="/x/50%%/no\\"de" "/v"');
  });
  it('liga: grava em ~/.config/systemd/user, daemon-reload e enable --now', async () => {
    const { s, arquivos, rodados } = pc('linux');
    const r = await ligarSempre(s, { node: '/usr/bin/node', origemVigia: ORIGEM, url: URL_SALA });
    expect(r).toMatchObject({ ok: true, estado: 'sempre-ligado' });
    expect(r.mensagem).toContain('loginctl enable-linger');
    const unidade = `/home/ana/.config/systemd/user/${UNIDADE}`;
    expect(arquivos.get(unidade)).toContain('ExecStart="/usr/bin/node"');
    expect(rodados).toEqual(['systemctl --user daemon-reload', `systemctl --user enable --now ${UNIDADE}`]);
  });
  it('já ligada: reinicia para valer a vigia nova; XDG_CONFIG_HOME manda na pasta', async () => {
    const m = pc('linux', { arquivos: [`/home/ana/.config/systemd/user/${UNIDADE}`] });
    await ligarSempre(m.s, { node: '/usr/bin/node', origemVigia: ORIGEM, url: URL_SALA });
    expect(m.rodados.at(-1)).toBe(`systemctl --user restart ${UNIDADE}`);
    expect(caminhoDaUnidade('/home/ana', '/cfg')).toBe(`/cfg/systemd/user/${UNIDADE}`);
    expect(caminhoDaUnidade('/home/ana', 'relativo')).toBe(`/home/ana/.config/systemd/user/${UNIDADE}`);
  });
  it('sem systemd (enable falhou): avisa e não deixa a unidade para trás', async () => {
    const m = pc('linux', { codigos: { 'systemctl --user enable': 1 } });
    const r = await ligarSempre(m.s, { node: '/usr/bin/node', origemVigia: ORIGEM, url: URL_SALA });
    expect(r).toMatchObject({ ok: false, estado: 'falhou' });
    expect(m.arquivos.has(`/home/ana/.config/systemd/user/${UNIDADE}`)).toBe(false);
  });
  it('desliga: disable --now, apaga a unidade e daemon-reload', async () => {
    const unidade = `/home/ana/.config/systemd/user/${UNIDADE}`;
    const m = pc('linux', { arquivos: [unidade] });
    const r = await desligarSempre(m.s);
    expect(r).toMatchObject({ ok: true, estado: 'sempre-desligado' });
    expect(m.arquivos.has(unidade)).toBe(false);
    expect(m.rodados).toEqual([`systemctl --user disable --now ${UNIDADE}`, 'systemctl --user daemon-reload']);
  });
});

describe('o resto', () => {
  it('outro sistema: sem suporte, sem rodar nada', async () => {
    const m = pc('linux');
    const s = { ...m.s, plataforma: 'freebsd' as const };
    expect(registroDaVigia(s)).toBeNull();
    expect((await ligarSempre(s, { node: '/n', origemVigia: ORIGEM, url: URL_SALA })).estado).toBe('sem-suporte');
    expect((await desligarSempre(s)).ok).toBe(true);
    expect(m.rodados).toEqual([]);
  });
  it('nodeEstavel: o atalho do Homebrew no lugar do Cellar; outro node fica como está', () => {
    const reais: Record<string, string> = { '/opt/homebrew/Cellar/node/24.1.0/bin/node': '/opt/homebrew/Cellar/node/24.1.0/bin/node', '/opt/homebrew/bin/node': '/opt/homebrew/Cellar/node/24.1.0/bin/node' };
    const rp = (p: string) => {
      if (reais[p]) return reais[p];
      throw new Error('ENOENT');
    };
    expect(nodeEstavel('/opt/homebrew/Cellar/node/24.1.0/bin/node', '/Users/ana', rp)).toBe('/opt/homebrew/bin/node');
    expect(nodeEstavel('/usr/local/bin/node', '/Users/ana', rp)).toBe('/usr/local/bin/node');
    expect(nodeEstavel('/Users/ana/.nvm/versions/node/v24.1.0/bin/node', '/Users/ana', rp)).toBe('/Users/ana/.nvm/versions/node/v24.1.0/bin/node');
  });
  it('o servidor sobe desacoplado: detached, saídas no log, sem cmd nem shell', () => {
    const o = opcoesDoServidor(4796, 7, '/Users/ana/.sala-dos-claudinhos', { PATH: '/usr/bin' });
    expect(o).toMatchObject({ cwd: '/Users/ana/.sala-dos-claudinhos', detached: true, stdio: ['ignore', 7, 7], windowsHide: true });
    expect(o.env).toEqual({ PATH: '/usr/bin', SALA_PORT: '4796' });
    expect(o.shell).toBeUndefined();
  });
  it('a vigia do macOS e do Linux só usa o que vem com o Node e lê servidor.json', () => {
    const v = readFileSync(fileURLToPath(new URL('../scripts/vigia-plugin.mjs', import.meta.url)), 'utf8');
    const imports = [...v.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.every((i) => i!.startsWith('node:'))).toBe(true);
    expect(v).toContain("'servidor.json'");
    expect(v).not.toMatch(/cmd(\.exe)?['"]|powershell|shell:\s*true/i);
  });
});
