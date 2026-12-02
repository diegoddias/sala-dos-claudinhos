// "Sempre no ar" no macOS e no Linux: a vigia (vigia.mjs, a mesma ideia da vigia.ps1 do Windows) roda
// ao entrar no computador e volta se morrer. Quem cuida disso é o próprio sistema:
//
//   macOS  LaunchAgent do usuário em ~/Library/LaunchAgents/<ROTULO>.plist (RunAtLoad e KeepAlive),
//          carregado com launchctl bootstrap gui/<uid> (ou, se falhar, launchctl load -w)
//   Linux  unidade do systemd do usuário em ~/.config/systemd/user/sala-dos-claudinhos.service
//          (Restart=always, WantedBy=default.target), ligada com systemctl --user enable --now
//
// A vigia roda com o caminho absoluto do node: o launchd e o systemd não leem o PATH do terminal
// (sem Homebrew nem nvm). Desligar a vigia não derruba a sala no ar, como no Windows
// (AbandonProcessGroup no launchd, KillMode=process no systemd).
// O sistema (comandos e disco) vem de fora, para os testes rodarem em qualquer PC.

import { posix } from 'node:path';
import type { Plataforma } from './plataforma.ts';

export const ROTULO = 'io.github.diegoddias.sala-dos-claudinhos';
export const UNIDADE = 'sala-dos-claudinhos.service';

export interface SistemaSempre {
  plataforma: Plataforma;
  home: string;
  uid: number;
  /** a pasta da sala (~/.sala-dos-claudinhos), onde ficam a vigia, servidor.json e sala.log */
  dirSala: string;
  /** $XDG_CONFIG_HOME, se houver */
  xdgConfig?: string;
  existe: (p: string) => boolean;
  /** grava o arquivo inteiro, criando a pasta */
  escrever: (p: string, texto: string) => void;
  copiar: (de: string, para: string) => void;
  apagar: (p: string) => void;
  /** lança se não existir */
  realpath: (p: string) => string;
  rodar: (cmd: string, args: string[]) => Promise<{ codigo: number; saida: string }>;
}

export interface ResultadoSempre {
  ok: boolean;
  estado: 'sempre-ligado' | 'sempre-desligado' | 'falhou' | 'sem-suporte';
  mensagem: string;
}

export function caminhoDoPlist(home: string): string {
  return posix.join(home, 'Library', 'LaunchAgents', `${ROTULO}.plist`);
}

export function caminhoDaUnidade(home: string, xdgConfig?: string): string {
  const base = xdgConfig && xdgConfig.startsWith('/') ? xdgConfig : posix.join(home, '.config');
  return posix.join(base, 'systemd', 'user', UNIDADE);
}

/** Onde o sistema guarda o registro da vigia; null fora do macOS e do Linux. */
export function registroDaVigia(s: Pick<SistemaSempre, 'plataforma' | 'home' | 'xdgConfig'>): string | null {
  if (s.plataforma === 'darwin') return caminhoDoPlist(s.home);
  if (s.plataforma === 'linux') return caminhoDaUnidade(s.home, s.xdgConfig);
  return null;
}

/**
 * Um caminho do node que sobrevive a atualizar o Node: o node do Homebrew roda de dentro do Cellar
 * (/opt/homebrew/Cellar/node/24.1.0/bin/node), que some na versão seguinte; o atalho
 * /opt/homebrew/bin/node fica. Se um dos atalhos conhecidos leva ao mesmo node, vale o atalho.
 */
export function nodeEstavel(execPath: string, home: string, realpath: (p: string) => string): string {
  const atalhos = ['/opt/homebrew/bin/node', '/usr/local/bin/node', posix.join(home, '.local', 'node', 'bin', 'node'), '/usr/bin/node'];
  if (atalhos.includes(execPath)) return execPath;
  let real: string;
  try {
    real = realpath(execPath);
  } catch {
    return execPath;
  }
  for (const a of atalhos) {
    try {
      if (realpath(a) === real) return a;
    } catch {
      /* não existe */
    }
  }
  return execPath;
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** O LaunchAgent: roda a vigia ao entrar e de novo se ela sair; saída no sala.log. */
export function plistDaVigia(o: { node: string; vigia: string; dirSala: string }): string {
  const log = posix.join(o.dirSala, 'sala.log');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${ROTULO}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(o.node)}</string>
    <string>${xml(o.vigia)}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(o.dirSala)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;
}

/** Aspas do systemd: barra invertida e aspas escapadas, e % dobrado (senão vira especificador). */
const aspasSystemd = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`;

/** A unidade do systemd do usuário: a vigia sobe ao entrar e volta se sair. */
export function unidadeDaVigia(o: { node: string; vigia: string; dirSala: string }): string {
  const log = posix.join(o.dirSala, 'sala.log').replace(/%/g, '%%');
  return `[Unit]
Description=Sala dos Claudinhos (vigia do "sempre no ar")

[Service]
ExecStart=${aspasSystemd(o.node)} ${aspasSystemd(o.vigia)}
WorkingDirectory=${aspasSystemd(o.dirSala)}
Restart=always
RestartSec=5
KillMode=process
StandardOutput=append:${log}
StandardError=append:${log}

[Install]
WantedBy=default.target
`;
}

/** Liga o "sempre": copia a vigia para a pasta da sala, registra no sistema e liga já. */
export async function ligarSempre(s: SistemaSempre, o: { node: string; origemVigia: string; url: string }): Promise<ResultadoSempre> {
  const registro = registroDaVigia(s);
  if (!registro) return { ok: false, estado: 'sem-suporte', mensagem: 'O "sempre no ar" existe no Windows, no macOS e no Linux; neste sistema, rode /sala-dos-claudinhos quando quiser a sala.' };
  if (!s.existe(o.origemVigia)) return { ok: false, estado: 'falhou', mensagem: 'A vigia não está na pasta do plugin. Reinstale o plugin.' };
  // a vigia fica fora da pasta do plugin (que muda a cada versão) e lê servidor.json a cada volta
  const vigia = posix.join(s.dirSala, 'vigia.mjs');
  s.copiar(o.origemVigia, vigia);
  const node = nodeEstavel(o.node, s.home, s.realpath);
  const tirar = `Para tirar: /sala-dos-claudinhos sempre desligar`;

  if (s.plataforma === 'darwin') {
    s.escrever(registro, plistDaVigia({ node, vigia, dirSala: s.dirSala }));
    // já carregado (de antes): sai para carregar de novo com o arquivo novo
    await s.rodar('launchctl', ['bootout', `gui/${s.uid}/${ROTULO}`]);
    let r = await s.rodar('launchctl', ['bootstrap', `gui/${s.uid}`, registro]);
    if (r.codigo !== 0) r = await s.rodar('launchctl', ['load', '-w', registro]);
    if (r.codigo !== 0) return { ok: false, estado: 'falhou', mensagem: `Não consegui registrar a sala no launchd (launchctl). O arquivo ficou em ${registro}.` };
    return { ok: true, estado: 'sempre-ligado', mensagem: `Pronto: a sala sobe sozinha quando você entra no Mac e volta se cair. Endereço: ${o.url}\n${tirar}` };
  }

  const tinha = s.existe(registro);
  s.escrever(registro, unidadeDaVigia({ node, vigia, dirSala: s.dirSala }));
  await s.rodar('systemctl', ['--user', 'daemon-reload']);
  const r = await s.rodar('systemctl', ['--user', 'enable', '--now', UNIDADE]);
  if (r.codigo !== 0) {
    s.apagar(registro);
    await s.rodar('systemctl', ['--user', 'daemon-reload']);
    return {
      ok: false,
      estado: 'falhou',
      mensagem: 'Não consegui ligar a vigia no systemd do usuário (systemctl --user). Sem o systemd, rode /sala-dos-claudinhos quando quiser a sala.',
    };
  }
  // já estava ligada: reinicia para valer a vigia e o node novos
  if (tinha) await s.rodar('systemctl', ['--user', 'restart', UNIDADE]);
  return {
    ok: true,
    estado: 'sempre-ligado',
    mensagem:
      `Pronto: a sala sobe sozinha quando você entra no computador e volta se cair. Endereço: ${o.url}\n` +
      `Para ela ficar no ar mesmo sem você entrar: loginctl enable-linger\n${tirar}`,
  };
}

/** Desliga o "sempre": tira o registro do sistema e apaga o arquivo. A sala no ar continua. */
export async function desligarSempre(s: SistemaSempre): Promise<ResultadoSempre> {
  const registro = registroDaVigia(s);
  if (!registro) return { ok: true, estado: 'sem-suporte', mensagem: 'O "sempre no ar" não existe neste sistema; não há nada para desligar aqui.' };
  const tinha = s.existe(registro);
  if (s.plataforma === 'darwin') {
    const r = await s.rodar('launchctl', ['bootout', `gui/${s.uid}/${ROTULO}`]);
    if (r.codigo !== 0 && tinha) await s.rodar('launchctl', ['unload', '-w', registro]);
  } else {
    await s.rodar('systemctl', ['--user', 'disable', '--now', UNIDADE]);
  }
  if (tinha) s.apagar(registro);
  if (s.plataforma === 'linux') await s.rodar('systemctl', ['--user', 'daemon-reload']);
  const onde = s.plataforma === 'darwin' ? 'quando você entra no Mac' : 'quando você entra no computador';
  return {
    ok: true,
    estado: 'sempre-desligado',
    mensagem: `${tinha ? `Pronto: a sala não sobe mais sozinha ${onde}.` : 'O "sempre no ar" já estava desligado.'} A sala que estiver no ar continua até você desligar o computador.`,
  };
}
