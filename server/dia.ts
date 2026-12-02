// Os números de hoje de cada conversa da sala (com os subagentes): ferramentas usadas, arquivos mexidos,
// agentes chamados e tempo na lida. Alimentam o "Claude do dia" e as conquistas do crachá.
//
// Cada arquivo tem um leitor incremental (o mesmo esquema do consumo): na primeira vez lê só o final,
// depois só o que cresceu. Por arquivo e por dia guarda os instantes dos eventos e os ids vistos; os
// números saem juntando a conversa e os subagentes. Só números: nenhum conteúdo sai daqui.

import type { DiaNumeros, DiaSessao } from '../shared/types.ts';
import { FUSO, JANELA_BYTES, diaLocal, type FontesDeUso } from './consumo.ts';
import { LeitorJsonl, type Json } from './jsonl.ts';
import { comemoracaoDe } from './transcript.ts';

/** Intervalo a partir do qual o claudinho saiu da lida (não conta no tempo ativo e quebra a sequência). */
export const PAUSA_MS = 5 * 60_000;

const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);
const AGENT_TOOLS = new Set(['Agent', 'Task']);

/** O que um arquivo deixou num dia. */
export interface Acumulado {
  /** instantes (ms) das linhas do dia, na ordem do arquivo */
  eventos: number[];
  ferramentas: Set<string>;
  arquivos: Set<string>;
  agentes: Set<string>;
  madrugador: boolean;
  coruja: boolean;
  /** git commit / git push pedidos no dia, esperando o resultado (id do tool_use → nome e entrada) */
  gitPendentes: Map<string, { nome: string; input: Json }>;
  /** commits e pushes que deram certo no dia (ids do tool_use) */
  commits: Set<string>;
}

export const acumuladoVazio = (): Acumulado => ({
  eventos: [], ferramentas: new Set(), arquivos: new Set(), agentes: new Set(), madrugador: false, coruja: false, gitPendentes: new Map(), commits: new Set(),
});

const GIT = /\bgit\s+(commit|push)\b/i;

const formatosHora = new Map<string, Intl.DateTimeFormat>();
/** A hora (0 a 23) no fuso dado. */
export function horaLocal(ms: number, fuso = FUSO): number {
  let f = formatosHora.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: fuso, hour: '2-digit', hourCycle: 'h23' });
    formatosHora.set(fuso, f);
  }
  return Number(f.format(new Date(ms))) % 24;
}

/** O mesmo arquivo escrito de jeitos diferentes conta uma vez (barras e a letra do disco no Windows). */
export function chaveDoArquivo(p: string): string {
  const s = p.replace(/\\/g, '/');
  return /^[a-z]:\//i.test(s) ? s.toLowerCase() : s;
}

/**
 * Uma linha do transcript no acumulado do dia dela. Conta como evento toda linha da conversa (do Claude
 * ou da pessoa) com horário; ferramentas, arquivos e agentes vêm dos tool_use das linhas do Claude.
 */
export function anotarLinha(raw: Json, porDia: Map<string, Acumulado>, fuso = FUSO): boolean {
  if (!raw || (raw.type !== 'assistant' && raw.type !== 'user')) return false;
  const ts = typeof raw.timestamp === 'string' ? Date.parse(raw.timestamp) || 0 : 0;
  if (!ts) return false;
  const dia = diaLocal(ts, fuso);
  let a = porDia.get(dia);
  if (!a) {
    a = acumuladoVazio();
    porDia.set(dia, a);
  }
  a.eventos.push(ts);
  const h = horaLocal(ts, fuso);
  if (h < 7) a.madrugador = true;
  if (h >= 22) a.coruja = true;
  if (raw.type === 'assistant' && Array.isArray(raw.message?.content)) {
    for (const b of raw.message.content) {
      if (b?.type !== 'tool_use' || typeof b.id !== 'string') continue;
      const nome = String(b.name ?? '');
      a.ferramentas.add(b.id);
      if (AGENT_TOOLS.has(nome)) a.agentes.add(b.id);
      if (EDIT_TOOLS.has(nome)) {
        const f = b.input?.file_path ?? b.input?.notebook_path;
        if (typeof f === 'string' && f) a.arquivos.add(chaveDoArquivo(f));
      }
      if (typeof b.input?.command === 'string' && GIT.test(b.input.command)) a.gitPendentes.set(b.id, { nome, input: b.input });
    }
  }
  // o resultado de um git commit/push: deu certo, conta no dia do resultado (a plantinha cresce)
  if (raw.type === 'user' && Array.isArray(raw.message?.content)) {
    for (const b of raw.message.content) {
      if (b?.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
      for (const outro of porDia.values()) {
        const p = outro.gitPendentes.get(b.tool_use_id);
        if (!p) continue;
        outro.gitPendentes.delete(b.tool_use_id);
        const c = comemoracaoDe(p.nome, p.input, b);
        if (c === 'commit' || c === 'push') a.commits.add(b.tool_use_id);
        break;
      }
    }
  }
  return true;
}

/** Junta os acumulados do dia (conversa e subagentes) nos números do dia. */
export function numerosDoDia(acs: Acumulado[]): DiaNumeros {
  const ts = acs.flatMap((a) => a.eventos).sort((x, y) => x - y);
  let ativoMs = 0;
  let seq = 0;
  let maiorSequenciaMs = 0;
  for (let i = 1; i < ts.length; i++) {
    const gap = ts[i] - ts[i - 1];
    if (gap < PAUSA_MS) {
      ativoMs += gap;
      seq += gap;
      if (seq > maiorSequenciaMs) maiorSequenciaMs = seq;
    } else seq = 0;
  }
  const uniao = (k: 'ferramentas' | 'arquivos' | 'agentes' | 'commits') => {
    const s = new Set<string>();
    for (const a of acs) for (const v of a[k]) s.add(v);
    return s.size;
  };
  return {
    ferramentas: uniao('ferramentas'),
    arquivos: uniao('arquivos'),
    agentes: uniao('agentes'),
    ativoMs,
    maiorSequenciaMs,
    madrugador: acs.some((a) => a.madrugador),
    coruja: acs.some((a) => a.coruja),
    ...(ts.length ? { primeiroEm: ts[0], ultimoEm: ts[ts.length - 1] } : {}),
    ...(uniao('commits') ? { commits: uniao('commits') } : {}),
  };
}

/** Leitor incremental de um transcript, guardando o acumulado de cada dia. */
export class LeitorDoDia extends LeitorJsonl {
  readonly porDia = new Map<string, Acumulado>();
  /** a primeira linha lida (ms) */
  primeiroTs = 0;
  private fuso: string;

  constructor(file: string, janela = JANELA_BYTES, fuso = FUSO) {
    super(file, janela);
    this.fuso = fuso;
  }

  protected linha(raw: Json): boolean {
    const ok = anotarLinha(raw, this.porDia, this.fuso);
    if (ok) {
      const ts = Date.parse(raw.timestamp);
      if (!this.primeiroTs || ts < this.primeiroTs) this.primeiroTs = ts;
    }
    return ok;
  }

  protected zerar(): void {
    super.zerar();
    this.porDia.clear();
    this.primeiroTs = 0;
  }

  /** Esquece os dias antes de `dia` (AAAA-MM-DD). */
  esquecerAntesDe(dia: string): void {
    for (const k of this.porDia.keys()) if (k < dia) this.porDia.delete(k);
  }
}

export interface DiaOpcoes {
  fuso?: string;
  janela?: number;
  agora?: () => number;
  /** de quanto em quanto tempo procura subagentes novos na pasta */
  subagentesMs?: number;
}

/** Os números de hoje por conversa, juntando os leitores dela e dos subagentes. */
export class Dia {
  private leitores = new Map<string, { leitor: LeitorDoDia; usadoEm: number }>();
  private arquivos = new Map<string, { em: number; v: ReturnType<FontesDeUso['arquivosDeUso']> }>();
  private fuso: string;
  private janela: number;
  private agora: () => number;
  private subMs: number;
  private fontes: FontesDeUso;

  constructor(fontes: FontesDeUso, o: DiaOpcoes = {}) {
    this.fontes = fontes;
    this.fuso = o.fuso ?? FUSO;
    this.janela = o.janela ?? JANELA_BYTES;
    this.agora = o.agora ?? Date.now;
    this.subMs = o.subagentesMs ?? 5000;
  }

  /** O dia de hoje no fuso (AAAA-MM-DD). */
  hoje(): string {
    return diaLocal(this.agora(), this.fuso);
  }

  private leitor(file: string, now: number, dia: string): LeitorDoDia {
    let e = this.leitores.get(file);
    if (!e) {
      e = { leitor: new LeitorDoDia(file, this.janela, this.fuso), usadoEm: now };
      this.leitores.set(file, e);
    }
    e.usadoEm = now;
    e.leitor.atualizar();
    e.leitor.esquecerAntesDe(dia);
    return e.leitor;
  }

  private arquivosDe(id: string, now: number) {
    const c = this.arquivos.get(id);
    if (c && now - c.em < this.subMs) return c.v;
    const v = this.fontes.arquivosDeUso(id);
    this.arquivos.set(id, { em: now, v });
    return v;
  }

  daSessao(id: string): DiaSessao | null {
    const now = this.agora();
    const arq = this.arquivosDe(id, now);
    if (!arq) return null;
    const dia = diaLocal(now, this.fuso);
    const principal = this.leitor(arq.principal, now, dia);
    const todos = [principal, ...arq.subagentes.map((s) => this.leitor(s.file, now, dia))];
    const acs = todos.map((l) => l.porDia.get(dia)).filter((a): a is Acumulado => !!a);
    // a janela começou hoje (sem o arquivo inteiro): o que veio antes no dia não entrou
    const parcial = !principal.inteiro && !!principal.primeiroTs && diaLocal(principal.primeiroTs, this.fuso) >= dia;
    return { sessionId: id, ...numerosDoDia(acs), parcial };
  }

  /** Esquece leitores parados há muito tempo (sessão que saiu da sala). */
  podar(maxIdadeMs = 15 * 60_000): void {
    const now = this.agora();
    for (const [f, e] of this.leitores) if (now - e.usadoEm > maxIdadeMs) this.leitores.delete(f);
    for (const [id, a] of this.arquivos) if (now - a.em > maxIdadeMs) this.arquivos.delete(id);
  }
}
