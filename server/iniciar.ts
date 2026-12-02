// Iniciador da sala do plugin: sobe o servidor empacotado DESACOPLADO de quem chamou (a conversa
// pode fechar e o app pode desligar o painel: a sala continua no ar), reinicia numa versão nova,
// põe uma conversa na lista e liga ou desliga o "sempre no ar" (Windows, macOS e Linux).
//
// Quem chama: o comando /sala-dos-claudinhos do plugin ($.process.run) e a skill de instalação
// (o próprio Claude, pelo terminal). Empacotado (com iniciar-cli.ts) como servidor/iniciar.mjs, ao
// lado de sala.mjs.
//
//   node iniciar.mjs [subir|reiniciar|estado|sempre|sempre-desligar] [--porta N]
//                    [--sessao <id> [--nome <apelido>]] [--json]
//
// Mensagens em português para a pessoa; com --json, uma linha JSON { ok, estado, mensagem, url }.
// Não manda nada para fora de 127.0.0.1.

import { spawn, execFile, type SpawnOptions } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desligarSempre, ligarSempre, nodeEstavel, registroDaVigia, type SistemaSempre } from './sempre.ts';
import { TOKEN_DIR, TOKEN_FILE } from './token.ts';
import { ALLOWLIST_FILE, readAllowlist, writeAllowlist } from './allowlist.ts';
import { UUID, validarNome } from '../shared/ponte-lista.ts';
import { VERSAO, compararVersoes } from './versao.ts';

export const PORTA_PADRAO = 4777;
export const ATALHO_SEMPRE = 'Sala dos Claudinhos (plugin).lnk';
const WINDOWS = process.platform === 'win32';

export type Sondagem =
  | { tipo: 'nao-responde' }
  | { tipo: 'sala'; versao: string }
  /** uma sala de antes do /api/versao (responde 404 "rota desconhecida" e tem /api/config) */
  | { tipo: 'sala-antiga' }
  | { tipo: 'outro' };

export type Estado = 'no-ar' | 'subiu' | 'antiga' | 'ocupada' | 'falhou' | 'desligada' | 'sempre-ligado' | 'sempre-desligado' | 'sem-suporte' | 'erro';

export interface Resultado {
  ok: boolean;
  estado: Estado;
  mensagem: string;
  url?: string;
  versao?: string;
  versaoNoAr?: string;
  entrou?: boolean;
}

export function urlDaSala(porta: number): string {
  return `http://localhost:${porta}`;
}

export function lerArgs(argv: readonly string[]): { acao: string; porta: number; sessao?: string; nome?: string; json: boolean; erro?: string } {
  let acao = 'subir';
  let porta = Number(process.env.SALA_PORT) || PORTA_PADRAO;
  let sessao: string | undefined;
  let nome: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--json') json = true;
    else if (a === '--porta') porta = Number(argv[++i]);
    else if (a === '--sessao') sessao = argv[++i];
    else if (a === '--nome') nome = argv[++i];
    else if (!a.startsWith('--')) acao = a;
  }
  if (!Number.isInteger(porta) || porta < 1024 || porta > 65535) return { acao, porta: PORTA_PADRAO, json, erro: 'porta inválida (use 1024 a 65535)' };
  if (sessao !== undefined && !UUID.test(sessao)) return { acao, porta, json, erro: 'id de conversa inválido' };
  return { acao, porta, json, ...(sessao ? { sessao: sessao.toLowerCase() } : {}), ...(nome ? { nome } : {}) };
}

/** O que está escutando na porta, pelo GET /api/versao (e /api/config para uma sala antiga). */
export async function sondar(porta: number, timeoutMs = 1500): Promise<Sondagem> {
  const base = `http://127.0.0.1:${porta}`;
  let res: Response;
  try {
    res = await fetch(`${base}/api/versao`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { tipo: 'nao-responde' };
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return interpretarVersao(res.status, body, async () => {
    try {
      const c = await fetch(`${base}/api/config`, { signal: AbortSignal.timeout(timeoutMs) });
      const cfg = (await c.json().catch(() => null)) as Record<string, unknown> | null;
      return c.ok && !!cfg && typeof cfg.hoursWindow === 'number';
    } catch {
      return false;
    }
  });
}

export async function interpretarVersao(status: number, body: Record<string, unknown> | null, temConfig: () => Promise<boolean>): Promise<Sondagem> {
  if (status === 200 && body?.nome === 'sala-dos-claudinhos' && typeof body.versao === 'string') return { tipo: 'sala', versao: body.versao };
  if (status === 404 && body?.erro === 'rota desconhecida' && (await temConfig())) return { tipo: 'sala-antiga' };
  return { tipo: 'outro' };
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** O texto para a pessoa, conforme o que está na porta. */
export function mensagemDoEstado(s: Sondagem, porta: number, subiuAgora = false): Resultado {
  const url = urlDaSala(porta);
  if (s.tipo === 'sala') {
    if (compararVersoes(s.versao, VERSAO) < 0)
      return {
        ok: true,
        estado: 'antiga',
        url,
        versao: VERSAO,
        versaoNoAr: s.versao,
        mensagem: `A sala no ar é a versão ${s.versao}, mais velha que a do plugin (${VERSAO}). Ela funciona; para trocar pela nova: /sala-dos-claudinhos reiniciar\nEndereço: ${url}`,
      };
    return { ok: true, estado: subiuAgora ? 'subiu' : 'no-ar', url, versao: VERSAO, versaoNoAr: s.versao, mensagem: `${subiuAgora ? 'A sala subiu' : 'A sala está no ar'}: ${url}` };
  }
  if (s.tipo === 'sala-antiga')
    return {
      ok: true,
      estado: 'antiga',
      url,
      versao: VERSAO,
      mensagem: `A sala no ar é de uma versão antiga, de antes do plugin (${VERSAO}). Ela funciona; para trocar pela nova: /sala-dos-claudinhos reiniciar\nEndereço: ${url}`,
    };
  if (s.tipo === 'outro')
    return {
      ok: false,
      estado: 'ocupada',
      mensagem: `A porta ${porta} está ocupada por outro programa. Troque a porta da sala nas configurações do plugin (/config, sala-dos-claudinhos) e rode /sala-dos-claudinhos de novo.`,
    };
  return { ok: false, estado: 'desligada', mensagem: `A sala não está no ar (porta ${porta}).` };
}

function caminhoDoServidor(): string {
  return fileURLToPath(new URL('./sala.mjs', import.meta.url));
}

/** O log da sala (sem conteúdo de conversa); passa de 1 MB, recomeça. */
function abrirLog(): number {
  mkdirSync(TOKEN_DIR, { recursive: true, mode: 0o700 });
  const log = join(TOKEN_DIR, 'sala.log');
  try {
    if (statSync(log).size > 1024 * 1024) unlinkSync(log);
  } catch {
    /* ainda não existe */
  }
  return openSync(log, 'a');
}

/** Onde a vigia do "sempre no ar" acha o node e o servidor (a pasta do plugin muda a cada versão). */
export const ARQUIVO_SERVIDOR = join(TOKEN_DIR, 'servidor.json');

/** O node que a vigia usa: no macOS e no Linux, um caminho que sobrevive a atualizar o Node. */
function nodeDaVigia(): string {
  return WINDOWS ? process.execPath : nodeEstavel(process.execPath, homedir(), (p) => realpathSync(p));
}

function gravarServidor(porta: number): void {
  try {
    mkdirSync(TOKEN_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(ARQUIVO_SERVIDOR, JSON.stringify({ node: nodeDaVigia(), servidor: caminhoDoServidor(), porta, versao: VERSAO }, null, 2) + '\n', 'utf8');
  } catch {
    /* sem ele, a vigia usa o que já tinha */
  }
}

/**
 * Como o servidor sobe desacoplado, igual nos três sistemas: processo próprio (detached: no macOS e
 * no Linux, sessão e grupo próprios, longe dos sinais de quem chamou), sem as saídas de quem chamou
 * (vão para o log) e sem console no Windows. Nada de cmd nem shell.
 */
export function opcoesDoServidor(porta: number, fdLog: number, dir: string, env: NodeJS.ProcessEnv = process.env): SpawnOptions {
  return {
    cwd: dir,
    detached: true,
    stdio: ['ignore', fdLog, fdLog],
    windowsHide: true,
    env: { ...env, SALA_PORT: String(porta) },
  };
}

/** Sobe o servidor desacoplado e solto (unref): quem chamou pode sair e a sala fica. */
function iniciarServidor(porta: number): { saiu: () => number | null } {
  const fd = abrirLog();
  let codigo: number | null = null;
  const filho = spawn(process.execPath, [caminhoDoServidor(), '--porta', String(porta)], opcoesDoServidor(porta, fd, TOKEN_DIR));
  filho.on('exit', (c) => (codigo = c ?? 1));
  filho.on('error', () => (codigo = 1));
  filho.unref();
  closeSync(fd);
  return { saiu: () => codigo };
}

function vigiaInstalada(): boolean {
  if (!WINDOWS) {
    const registro = registroDaVigia(sistemaReal());
    return !!registro && existsSync(registro);
  }
  const atalho = pastaInicializar();
  return !!atalho && existsSync(join(atalho, ATALHO_SEMPRE));
}

async function subir(porta: number): Promise<Resultado> {
  const antes = await sondar(porta);
  gravarServidor(porta);
  if (antes.tipo !== 'nao-responde') return mensagemDoEstado(antes, porta);
  if (!existsSync(caminhoDoServidor())) return { ok: false, estado: 'falhou', mensagem: 'O servidor da sala não está na pasta do plugin. Reinstale o plugin.' };
  const filho = iniciarServidor(porta);
  for (let i = 0; i < 50; i++) {
    await espera(300);
    const s = await sondar(porta, 800);
    if (s.tipo !== 'nao-responde') return mensagemDoEstado(s, porta, true);
    const c = filho.saiu();
    if (c !== null) {
      // 3 = porta ocupada: outra sala subindo junto (outra conversa, a vigia); confere de novo
      if (c === 3) {
        await espera(1000);
        const s2 = await sondar(porta);
        if (s2.tipo !== 'nao-responde') return mensagemDoEstado(s2, porta);
      }
      return { ok: false, estado: 'falhou', mensagem: `A sala não subiu (código ${c}). Veja o log em ${join(TOKEN_DIR, 'sala.log')}.` };
    }
  }
  return { ok: false, estado: 'falhou', mensagem: `A sala não respondeu em 15 s. Veja o log em ${join(TOKEN_DIR, 'sala.log')}.` };
}

function rodar(cmd: string, args: string[], timeoutMs = 20_000): Promise<{ codigo: number; saida: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs, encoding: 'utf8' }, (err, stdout) => {
      resolve({ codigo: err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : 1) : 0, saida: String(stdout ?? '') });
    });
  });
}

function powershell(script: string, timeoutMs?: number) {
  return rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], timeoutMs);
}

/** Uma sala antiga não sabe desligar pela ponte: no Windows, encerra o node que escuta na porta. */
async function encerrarNodeDaPorta(porta: number): Promise<boolean> {
  if (!WINDOWS) return false;
  const r = await powershell(
    `$c = Get-NetTCPConnection -LocalPort ${porta} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
      `if ($c) { $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force; 'ok' } }`,
  );
  return r.saida.includes('ok');
}

async function desligarSala(porta: number, s: Sondagem): Promise<boolean> {
  if (s.tipo === 'sala') {
    let token = '';
    try {
      token = readFileSync(TOKEN_FILE, 'utf8').trim();
    } catch {
      token = '';
    }
    try {
      const r = await fetch(`http://127.0.0.1:${porta}/api/ponte/desligar`, {
        method: 'POST',
        headers: { 'x-sala': '1', 'x-sala-token': token, 'content-type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(3000),
      });
      if (r.ok) return true;
    } catch {
      /* tenta o outro jeito */
    }
  }
  return encerrarNodeDaPorta(porta);
}

async function reiniciar(porta: number): Promise<Resultado> {
  const s = await sondar(porta);
  if (s.tipo === 'outro') return mensagemDoEstado(s, porta);
  if (s.tipo !== 'nao-responde') {
    gravarServidor(porta);
    if (!(await desligarSala(porta, s)))
      return {
        ok: false,
        estado: 'falhou',
        mensagem: `Não consegui desligar a sala que está no ar na porta ${porta}. Feche o programa dela (ou reinicie o computador) e rode /sala-dos-claudinhos de novo.`,
      };
    // espera a porta soltar; com a vigia do "sempre no ar", ela mesma sobe a versão nova
    const vigia = vigiaInstalada();
    for (let i = 0; i < (vigia ? 40 : 20); i++) {
      await espera(250);
      const agora = await sondar(porta, 500);
      if (agora.tipo === 'nao-responde' && !vigia) break;
      if (vigia && agora.tipo === 'sala' && compararVersoes(agora.versao, VERSAO) >= 0) return mensagemDoEstado(agora, porta, true);
    }
  }
  return subir(porta);
}

function entrar(sessao: string, nome: string | undefined): { ok: boolean; mensagem?: string } {
  const v = validarNome(nome);
  if (!v.ok) return { ok: false, mensagem: v.erro };
  const lista = existsSync(ALLOWLIST_FILE) ? readAllowlist() : [];
  if (lista === null) return { ok: false, mensagem: `A lista da ponte (${ALLOWLIST_FILE}) está fora do formato; não mexi nela.` };
  const atual = lista.find((e) => e.id === sessao);
  const nova = atual ? lista.map((e) => (e.id === sessao && v.nome ? { id: e.id, nome: v.nome } : e)) : [...lista, v.nome ? { id: sessao, nome: v.nome } : { id: sessao }];
  writeAllowlist(nova);
  return { ok: true };
}

// ---- "sempre no ar" (Windows): atalho escondido na pasta Inicializar que roda a vigia ----

function pastaInicializar(): string | null {
  if (!WINDOWS || !process.env.APPDATA) return null;
  return join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}

/** Aspas simples do PowerShell: dobra as de dentro. */
const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;

// ---- "sempre no ar" no macOS e no Linux: LaunchAgent ou systemd do usuário (sempre.ts) ----

function sistemaReal(): SistemaSempre {
  return {
    plataforma: process.platform,
    home: homedir(),
    uid: typeof process.getuid === 'function' ? process.getuid() : 0,
    dirSala: TOKEN_DIR,
    ...(process.env.XDG_CONFIG_HOME ? { xdgConfig: process.env.XDG_CONFIG_HOME } : {}),
    existe: (p) => existsSync(p),
    escrever: (p, texto) => {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, texto, 'utf8');
    },
    copiar: (de, para) => {
      mkdirSync(dirname(para), { recursive: true, mode: 0o700 });
      copyFileSync(de, para);
    },
    apagar: (p) => {
      try {
        unlinkSync(p);
      } catch {
        /* já não existe */
      }
    },
    realpath: (p) => realpathSync(p),
    rodar: (cmd, args) => rodar(cmd, args),
  };
}

async function sempreUnix(porta: number): Promise<Resultado> {
  gravarServidor(porta);
  return ligarSempre(sistemaReal(), {
    node: process.execPath,
    origemVigia: fileURLToPath(new URL('./vigia.mjs', import.meta.url)),
    url: urlDaSala(porta),
  }).then((r) => (r.ok ? { ...r, url: urlDaSala(porta) } : r));
}

async function sempre(porta: number): Promise<Resultado> {
  if (!WINDOWS) return sempreUnix(porta);
  const inicio = pastaInicializar();
  if (!inicio) return { ok: false, estado: 'falhou', mensagem: 'Não achei a pasta Inicializar do Windows (falta a variável APPDATA).' };
  const origem = fileURLToPath(new URL('./vigia.ps1', import.meta.url));
  if (!existsSync(origem)) return { ok: false, estado: 'falhou', mensagem: 'A vigia não está na pasta do plugin. Reinstale o plugin.' };
  mkdirSync(TOKEN_DIR, { recursive: true, mode: 0o700 });
  // a vigia fica fora da pasta do plugin (que muda a cada versão) e lê servidor.json a cada volta
  const vigia = join(TOKEN_DIR, 'vigia.ps1');
  copyFileSync(origem, vigia);
  gravarServidor(porta);
  const atalho = join(inicio, ATALHO_SEMPRE);
  const pwsh = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = `-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${vigia}"`;
  const r = await powershell(
    `$s = New-Object -ComObject WScript.Shell; $l = $s.CreateShortcut(${ps(atalho)}); $l.TargetPath = ${ps(pwsh)}; ` +
      `$l.Arguments = ${ps(args)}; $l.WorkingDirectory = ${ps(TOKEN_DIR)}; $l.WindowStyle = 7; ` +
      `$l.Description = ${ps(`Sala dos Claudinhos em ${urlDaSala(porta)}`)}; $l.Save(); 'ok'`,
  );
  if (!r.saida.includes('ok')) return { ok: false, estado: 'falhou', mensagem: 'Não consegui criar o atalho na pasta Inicializar do Windows.' };
  // liga a vigia já. Testado no Windows 11: o PowerShell solto (detached) não tem console e sai na
  // hora, e o Start-Process dentro de outro PowerShell falha sem janela; o `start /b` do cmd
  // deixa a vigia num console escondido, fora do processo de quem chamou, e o cmd sai em seguida.
  // Espera o cmd sair: se o iniciador sair antes, o cmd morre junto, antes de soltar a vigia.
  await new Promise<void>((resolve) => {
    const c = spawn('cmd.exe', ['/d', '/c', 'start', '""', '/b', pwsh, '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', vigia], {
      cwd: TOKEN_DIR,
      stdio: 'ignore',
      windowsHide: true,
    });
    c.on('exit', () => resolve());
    c.on('error', () => resolve());
    setTimeout(resolve, 10_000).unref();
  });
  return {
    ok: true,
    estado: 'sempre-ligado',
    url: urlDaSala(porta),
    mensagem: `Pronto: a sala sobe sozinha quando o Windows inicia e volta se cair. Endereço: ${urlDaSala(porta)}\nPara tirar: /sala-dos-claudinhos sempre desligar`,
  };
}

async function sempreDesligar(): Promise<Resultado> {
  if (!WINDOWS) return desligarSempre(sistemaReal());
  const inicio = pastaInicializar();
  if (!inicio) return { ok: true, estado: 'sempre-desligado', mensagem: 'O "sempre no ar" já estava desligado.' };

  const atalho = join(inicio, ATALHO_SEMPRE);
  const tinha = existsSync(atalho);
  if (tinha) unlinkSync(atalho);
  const vigia = join(TOKEN_DIR, 'vigia.ps1');
  await powershell(
    `Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like ${ps(`*-File*${vigia}*`)} -and $_.CommandLine -notlike '*Start-Process*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`,
  );
  return {
    ok: true,
    estado: 'sempre-desligado',
    mensagem: `${tinha ? 'Pronto: a sala não sobe mais sozinha com o Windows.' : 'O "sempre no ar" já estava desligado.'} A sala que estiver no ar continua até você desligar o computador.`,
  };
}

export async function principal(argv: readonly string[]): Promise<Resultado> {
  const a = lerArgs(argv);
  if (a.erro) return { ok: false, estado: 'erro', mensagem: a.erro };
  let entrou: boolean | undefined;
  if (a.sessao) {
    const e = entrar(a.sessao, a.nome);
    if (!e.ok) return { ok: false, estado: 'erro', mensagem: e.mensagem ?? 'não consegui pôr a conversa na sala' };
    entrou = true;
  }
  let r: Resultado;
  if (a.acao === 'subir') r = await subir(a.porta);
  else if (a.acao === 'reiniciar') r = await reiniciar(a.porta);
  else if (a.acao === 'estado') r = mensagemDoEstado(await sondar(a.porta), a.porta);
  else if (a.acao === 'sempre') {
    r = await sempre(a.porta);
    if (r.ok) {
      const s = await subir(a.porta);
      if (!s.ok) r = { ...r, mensagem: `${r.mensagem}\n${s.mensagem}` };
    }
  } else if (a.acao === 'sempre-desligar') r = await sempreDesligar();
  else r = { ok: false, estado: 'erro', mensagem: `ação desconhecida: ${a.acao} (use subir, reiniciar, estado, sempre ou sempre-desligar)` };
  if (entrou) r = { ...r, entrou, mensagem: `Esta conversa entrou na Sala dos Claudinhos.\n${r.mensagem}` };
  return r;
}
