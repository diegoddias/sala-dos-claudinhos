// "Conversa nova": a conversa nasce no app desktop do Claude (fica sincronizada no app, na sala e no
// terminal) e a sala chama ela sozinha quando aparecer.
//
// O app aceita o link claude://code/new?folder=<pasta> (o mesmo do atalho "ccd"): abre uma conversa
// nova do Claude Code já na pasta. Ela só existe de verdade depois da primeira mensagem. Então a sala
// guarda um pedido em memória (pasta, nome, quando, até quando) e, a cada olhada nas sessões, procura
// uma sessão NOVA naquela pasta: criada depois do pedido e que não existia quando o pedido foi feito.
// Achou: entra na lista da ponte pelo mesmo caminho do "Chamar". Expirou: só descarta.

import { realpathSync, statSync } from 'node:fs';
import type { SessionInfo } from '../shared/types.ts';
import { CONTROLE, validarNome } from '../shared/ponte-lista.ts';

export const NOVA_EXPIRA_MS = 15 * 60_000;
export const MAX_PASTA = 1024;
/** no máximo isso na lista de pastas conhecidas */
export const MAX_PASTAS = 150;

const UNC = /^[\\/]{2}/;
const DRIVE = /^[A-Za-z]:[\\/]/;

/**
 * O sistema das regras de caminho: o nome do Node ('win32', 'darwin', 'linux'...) ou, como antes,
 * true para Windows e false para os outros.
 */
export type SistemaPasta = boolean | NodeJS.Platform;
const ehWindows = (s: SistemaPasta) => s === true || s === 'win32';
/** o disco padrão do macOS (APFS) e o do Windows não diferenciam maiúsculas */
const semCaixa = (s: SistemaPasta) => ehWindows(s) || s === 'darwin';

export interface FsPasta {
  /** lança se não existir */
  isDir: (p: string) => boolean;
  /** lança se não existir */
  realpath: (p: string) => string;
}

export const fsReal: FsPasta = {
  isDir: (p) => statSync(p).isDirectory(),
  realpath: (p) => realpathSync.native(p),
};

/** Caminho absoluto de uma pasta que existe, normalizado; nada de rede (UNC) nem caractere de controle. */
export function validarPasta(raw: unknown, fs: FsPasta = fsReal, sistema: SistemaPasta = process.platform): { ok: true; pasta: string } | { ok: false; erro: string } {
  const win = ehWindows(sistema);
  if (typeof raw !== 'string') return { ok: false, erro: 'pasta inválida' };
  if (raw.length > MAX_PASTA) return { ok: false, erro: 'caminho comprido demais' };
  if (CONTROLE.test(raw)) return { ok: false, erro: 'caminho com caractere de controle' };
  const p = raw.trim().replace(/^"(.*)"$/, '$1');
  if (!p) return { ok: false, erro: 'escolha ou digite uma pasta' };
  if (UNC.test(p)) return { ok: false, erro: 'pasta de rede não vale; use uma pasta deste PC' };
  if (win ? !DRIVE.test(p) : !p.startsWith('/'))
    return { ok: false, erro: win ? 'use o caminho completo (ex.: C:\\Projetos\\projeto)' : `use o caminho completo (ex.: ${sistema === 'darwin' ? '/Users' : '/home'}/voce/projeto)` };
  let real: string;
  try {
    if (!fs.isDir(p)) return { ok: false, erro: 'isso não é uma pasta' };
    real = fs.realpath(p);
  } catch {
    return { ok: false, erro: 'pasta não encontrada' };
  }
  if (UNC.test(real) || CONTROLE.test(real)) return { ok: false, erro: 'pasta de rede não vale; use uma pasta deste PC' };
  return { ok: true, pasta: real };
}

/** a primeira mensagem que vai escrita na conversa nova quando a pessoa não escreve outra */
export const PRIMEIRA_PADRAO = 'Oi! Esta conversa foi aberta pela Sala dos Claudinhos.';
export const MAX_PRIMEIRA = 2000;

/**
 * A primeira mensagem: o app escreve ela na caixa (parâmetro q) e a pessoa só aperta Enter; o link
 * não envia sozinho. Vazia = a padrão. Sem caracteres de controle além da quebra de linha.
 */
export function validarPrimeira(raw: unknown): { ok: true; texto: string } | { ok: false; erro: string } {
  if (raw === undefined || raw === null) return { ok: true, texto: PRIMEIRA_PADRAO };
  if (typeof raw !== 'string') return { ok: false, erro: 'primeira mensagem inválida' };
  const t = raw.replace(/\r\n?/g, '\n').trim();
  if (!t) return { ok: true, texto: PRIMEIRA_PADRAO };
  if (t.length > MAX_PRIMEIRA) return { ok: false, erro: `primeira mensagem passa de ${MAX_PRIMEIRA} letras` };
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(t)) return { ok: false, erro: 'primeira mensagem com caractere inválido' };
  return { ok: true, texto: t };
}

/** O link que abre uma conversa nova do Claude Code no app, já na pasta e com a primeira mensagem escrita. */
export function urlNova(pasta: string, primeira?: string): string {
  return `claude://code/new?folder=${encodeURIComponent(pasta)}${primeira ? `&q=${encodeURIComponent(primeira)}` : ''}`;
}

/**
 * Mesma pasta? Sem barra no fim. No Windows sem diferenciar maiúsculas nem o tipo de barra; no
 * macOS sem diferenciar maiúsculas (o disco padrão não diferencia); no Linux, exata.
 */
export function mesmaPasta(a: string | undefined, b: string | undefined, sistema: SistemaPasta = process.platform): boolean {
  if (!a || !b) return false;
  const win = ehWindows(sistema);
  const caixa = !semCaixa(sistema);
  const norm = (p: string) => {
    let s = win ? p.replace(/\//g, '\\') : p;
    while (s.length > 1 && /[\\/]$/.test(s) && !(win && /^[A-Za-z]:\\$/.test(s))) s = s.slice(0, -1);
    return caixa ? s : s.toLowerCase();
  };
  return norm(a) === norm(b);
}

/**
 * A sessão nasceu nessa pasta? Igual a ela, ou numa cópia de trabalho que o app cria dentro dela
 * (<pasta>\.claude\worktrees\<nome> no Windows, <pasta>/.claude/worktrees/<nome> no macOS e no
 * Linux) quando a pasta é um repositório git.
 */
export function nasceuNaPasta(cwd: string | undefined, pasta: string, sistema: SistemaPasta = process.platform): boolean {
  if (!cwd) return false;
  if (mesmaPasta(cwd, pasta, sistema)) return true;
  const win = ehWindows(sistema);
  const sep = win ? '\\' : '/';
  const c = win ? cwd.replace(/\//g, '\\') : cwd;
  const meio = `${sep}.claude${sep}worktrees${sep}`;
  const i = c.toLowerCase().lastIndexOf(meio);
  if (i <= 0) return false;
  const resto = c.slice(i + meio.length);
  return resto.length > 0 && !resto.includes(sep) && mesmaPasta(c.slice(0, i), pasta, sistema);
}

/** As pastas de trabalho das sessões locais, sem repetir, mais recentes primeiro. */
export function pastasConhecidas(snapshot: readonly SessionInfo[], sistema: SistemaPasta = process.platform): Array<{ pasta: string; lastActivity: number }> {
  const out: Array<{ pasta: string; lastActivity: number }> = [];
  for (const s of [...snapshot].sort((a, b) => b.lastActivity - a.lastActivity)) {
    if (!s.cwd || CONTROLE.test(s.cwd) || UNC.test(s.cwd)) continue;
    if (out.some((o) => mesmaPasta(o.pasta, s.cwd, sistema))) continue;
    out.push({ pasta: s.cwd, lastActivity: s.lastActivity });
    if (out.length >= MAX_PASTAS) break;
  }
  return out;
}

export interface PedidoNova {
  pasta: string;
  nome?: string;
  pedidoEm: number;
  expiraEm: number;
  /** as sessões que já existiam quando o pedido foi feito (nenhuma delas pode ser "a nova") */
  antes: ReadonlySet<string>;
  /** sem app desktop: a pessoa abre a conversa no terminal (`claude` na pasta) */
  modo?: 'terminal';
}

/** Como a sala mostra o pedido e o último resultado (sem os ids de antes). */
export interface EstadoNova {
  pedido?: { pasta: string; nome?: string; pedidoEm: number; expiraEm: number; modo?: 'terminal'; comando?: string };
  resultado?: { tipo: 'entrou'; id: string; rotulo: string; em: number } | { tipo: 'expirou' | 'falhou'; erro?: string; em: number };
}

export function novoPedido(pasta: string, nome: unknown, snapshot: readonly SessionInfo[], agora: number): { ok: true; pedido: PedidoNova } | { ok: false; erro: string } {
  const n = validarNome(nome);
  if (!n.ok) return { ok: false, erro: n.erro };
  return {
    ok: true,
    pedido: {
      pasta,
      ...(n.nome ? { nome: n.nome } : {}),
      pedidoEm: agora,
      expiraEm: agora + NOVA_EXPIRA_MS,
      antes: new Set(snapshot.map((s) => s.id.toLowerCase())),
    },
  };
}

/**
 * A sessão que nasceu do pedido, se já apareceu: na mesma pasta, fora da lista, que não existia no
 * pedido e criada (ou, sem a data de criação, com atividade) depois dele. A mais antiga dessas ganha.
 */
export function acharNova(
  pedido: PedidoNova,
  snapshot: readonly SessionInfo[],
  naLista: ReadonlyMap<string, unknown>,
  criadaEm: (id: string) => number | undefined,
  sistema: SistemaPasta = process.platform,
): SessionInfo | null {
  const achadas = snapshot.filter((s) => {
    const id = s.id.toLowerCase();
    if (pedido.antes.has(id) || naLista.has(id)) return false;
    if (!nasceuNaPasta(s.cwd, pedido.pasta, sistema)) return false;

    const nasceu = criadaEm(id) || s.lastActivity;
    return nasceu >= pedido.pedidoEm;
  });
  if (!achadas.length) return null;
  return achadas.sort((a, b) => (criadaEm(a.id.toLowerCase()) || a.lastActivity) - (criadaEm(b.id.toLowerCase()) || b.lastActivity))[0];
}
