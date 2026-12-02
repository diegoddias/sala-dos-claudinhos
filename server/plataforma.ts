// O que muda de um sistema para outro (Windows, macOS, Linux) nas coisas que a sala faz fora do
// navegador: abrir o link claude:// no app desktop e saber se o app está lá para abrir.
// As funções recebem o sistema e quem roda os comandos, para os testes não dependerem do PC.

import { execFile, execFileSync } from 'node:child_process';

export type Plataforma = NodeJS.Platform;

/** Como a conversa nova nasce: pelo app desktop (link claude://), pelo terminal (a pessoa roda `claude`) ou desligada. */
export type ModoNova = 'app' | 'terminal' | 'desligada';

/** O comando que entrega um link ao programa registrado para ele, sem shell (o link vai como um argumento só). */
export function comandoAbrirLink(url: string, plataforma: Plataforma = process.platform): [string, string[]] {
  // no Windows, o explorer.exe chamado pelo servidor não entregava o link ao app; o FileProtocolHandler entrega
  if (plataforma === 'win32') return ['rundll32.exe', ['url.dll,FileProtocolHandler', url]];
  if (plataforma === 'darwin') return ['open', [url]];
  return ['xdg-open', [url]];
}

/** Só o link da conversa nova sai daqui; qualquer outro é recusado antes de chegar ao sistema. */
export const LINK_NOVA = /^claude:\/\/code\/new\?folder=[^\s"]+$/;

export type Executar = (cmd: string, args: string[], cb: (err: Error | null) => void) => void;

const executarReal: Executar = (cmd, args, cb) => {
  execFile(cmd, args, { windowsHide: true }, (err) => cb(err));
};

/** Abre o link claude:// no app desktop. */
export function abrirLink(url: string, plataforma: Plataforma = process.platform, executar: Executar = executarReal): void {
  if (!LINK_NOVA.test(url)) throw new Error('link inesperado');
  const [cmd, args] = comandoAbrirLink(url, plataforma);
  executar(cmd, args, (err) => {
    if (err) console.error('[sala] não abri o app:', err.name);
  });
}

/** Roda um comando curto e devolve a saída; lança se ele não existe ou falha. */
export type Consultar = (cmd: string, args: string[]) => string;

const consultarReal: Consultar = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * O link claude:// tem quem abra? No Windows e no macOS o app desktop do Claude registra o
 * protocolo ao instalar, e é por ele que a sala sempre abriu: vale como sim. No Linux o app pode
 * nem existir; pergunta ao xdg-mime quem trata `x-scheme-handler/claude` (vazio ou erro = ninguém).
 */
export function linkClaudeTemDono(plataforma: Plataforma = process.platform, consultar: Consultar = consultarReal): boolean {
  if (plataforma === 'win32' || plataforma === 'darwin') return true;
  try {
    return consultar('xdg-mime', ['query', 'default', 'x-scheme-handler/claude']).trim().length > 0;
  } catch {
    return false;
  }
}

/** O modo da conversa nova neste PC: sem a lista da ponte não há o que chamar; sem app, pelo terminal. */
export function modoNova(temLista: boolean, plataforma: Plataforma = process.platform, consultar?: Consultar): ModoNova {
  if (!temLista) return 'desligada';
  return linkClaudeTemDono(plataforma, consultar) ? 'app' : 'terminal';
}

/** Aspas para mostrar um caminho num comando de terminal (o sh do macOS e do Linux). */
export function aspasSh(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** O comando que a pessoa roda no terminal para abrir a conversa nova na pasta, quando não há app. */
export function comandoTerminal(pasta: string): string {
  return `cd ${aspasSh(pasta)} && claude`;
}
