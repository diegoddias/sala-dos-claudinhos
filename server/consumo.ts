// Consumo de tokens por sessão, a partir de message.usage das linhas "assistant" do transcript.
//
// Cada arquivo (sessão e subagentes) tem um leitor incremental: na primeira vez lê só o final
// (JANELA_BYTES); depois, só o que cresceu desde o último byte lido. Nada é relido.
//
// O app grava uma linha por bloco de conteúdo (thinking, text, tool_use) e repete em cada uma o mesmo
// message.id com o mesmo usage. Por isso cada chamada ao modelo conta uma vez só, pelo message.id
// (sem ele, requestId; sem ele, uuid da linha). Se duas linhas do mesmo id trouxerem números
// diferentes (streaming parcial), fica o maior de cada campo.

import type { ConsumoDetalhe, ConsumoModelo, ConsumoResumo, ConsumoSubagente, Uso } from '../shared/types.ts';
import { ESCRITA_1H, ESCRITA_5M, precoDe } from '../shared/precos.ts';
import { LeitorJsonl, type Json } from './jsonl.ts';
import { humanText } from './transcript.ts';

export const FUSO = 'America/Sao_Paulo';
/** Na primeira leitura, até este tanto do final do arquivo. */
export const JANELA_BYTES = 8 * 1024 * 1024;

export interface Registro {
  id: string;
  ts: number;
  dia: string;
  modelo: string;
  entrada: number;
  saida: number;
  cacheEscrita: number;
  /** parte da escrita com TTL de 1 h (custa mais) */
  cacheEscrita1h: number;
  cacheLeitura: number;
}

const formatos = new Map<string, Intl.DateTimeFormat>();
/** AAAA-MM-DD no fuso dado. */
export function diaLocal(ms: number, fuso = FUSO): string {
  let f = formatos.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatos.set(fuso, f);
  }
  return f.format(new Date(ms));
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Uma linha do transcript vira um registro de uso, ou null. */
export function registroDe(raw: Json, fuso = FUSO): Registro | null {
  if (!raw || raw.type !== 'assistant') return null;
  const m = raw.message;
  const u = m?.usage;
  if (!u || typeof u !== 'object') return null;
  const modelo = typeof m.model === 'string' ? m.model : '';
  if (!modelo || modelo === '<synthetic>') return null; // mensagens do próprio app, sem chamada ao modelo
  const id = (typeof m.id === 'string' && m.id) || (typeof raw.requestId === 'string' && raw.requestId) || (typeof raw.uuid === 'string' && raw.uuid);
  if (!id) return null;
  const ts = typeof raw.timestamp === 'string' ? Date.parse(raw.timestamp) || 0 : 0;
  if (!ts) return null;
  return {
    id,
    ts,
    dia: diaLocal(ts, fuso),
    modelo,
    entrada: num(u.input_tokens),
    saida: num(u.output_tokens),
    cacheEscrita: num(u.cache_creation_input_tokens),
    cacheEscrita1h: num(u.cache_creation?.ephemeral_1h_input_tokens),
    cacheLeitura: num(u.cache_read_input_tokens),
  };
}

/** Mensagem de gente (abre uma vez nova): não é resultado de ferramenta nem texto injetado. */
function pedidoDaPessoa(raw: Json): boolean {
  if (!raw || raw.type !== 'user' || raw.isMeta || raw.toolUseResult || raw.isSidechain) return false;
  const t = humanText(raw).trim();
  return !!t && !t.startsWith('<');
}

export const usoZero = (): Uso => ({ entrada: 0, saida: 0, cacheEscrita: 0, cacheLeitura: 0 });
export const totalDe = (u: Uso) => u.entrada + u.saida + u.cacheEscrita + u.cacheLeitura;
function somar(a: Uso, r: Uso): void {
  a.entrada += r.entrada;
  a.saida += r.saida;
  a.cacheEscrita += r.cacheEscrita;
  a.cacheLeitura += r.cacheLeitura;
}
/** Contexto que o modelo viu nessa chamada. */
export const contextoDe = (r: Registro) => r.entrada + r.cacheLeitura + r.cacheEscrita;

/** US$ de um registro, ou undefined se o modelo não está na tabela. */
export function custoDe(r: Registro): number | undefined {
  const p = precoDe(r.modelo);
  if (!p) return undefined;
  const w1h = Math.min(r.cacheEscrita1h, r.cacheEscrita);
  const w5m = r.cacheEscrita - w1h;
  return (r.entrada * p.entrada + r.saida * p.saida + r.cacheLeitura * p.cacheLeitura + w5m * p.entrada * ESCRITA_5M + w1h * p.entrada * ESCRITA_1H) / 1e6;
}

/** Leitor incremental de um transcript: guarda o último byte lido e os registros de uso já vistos. */
export class LeitorDeUso extends LeitorJsonl {
  readonly registros = new Map<string, Registro>();
  /** timestamp da última mensagem da pessoa */
  ultimoPedidoEm = 0;
  private fuso: string;

  constructor(file: string, janela = JANELA_BYTES, fuso = FUSO) {
    super(file, janela);
    this.fuso = fuso;
  }

  protected linha(raw: Json): boolean {
    if (raw?.type === 'user') {
      if (pedidoDaPessoa(raw)) {
        const ts = Date.parse(raw.timestamp) || 0;
        if (ts > this.ultimoPedidoEm) this.ultimoPedidoEm = ts;
      }
      return false;
    }
    const r = registroDe(raw, this.fuso);
    if (!r) return false;
    const antes = this.registros.get(r.id);
    if (antes) {
      // a mesma chamada em outra linha: fica o maior de cada número
      antes.entrada = Math.max(antes.entrada, r.entrada);
      antes.saida = Math.max(antes.saida, r.saida);
      antes.cacheEscrita = Math.max(antes.cacheEscrita, r.cacheEscrita);
      antes.cacheEscrita1h = Math.max(antes.cacheEscrita1h, r.cacheEscrita1h);
      antes.cacheLeitura = Math.max(antes.cacheLeitura, r.cacheLeitura);
    } else this.registros.set(r.id, r);
    return true;
  }

  protected zerar(): void {
    super.zerar();
    this.registros.clear();
    this.ultimoPedidoEm = 0;
  }

  /** Registro mais antigo lido (ms). */
  primeiroTs(): number | undefined {
    let min: number | undefined;
    for (const r of this.registros.values()) if (min === undefined || r.ts < min) min = r.ts;
    return min;
  }

  ultimo(): Registro | undefined {
    let u: Registro | undefined;
    for (const r of this.registros.values()) if (!u || r.ts >= u.ts) u = r;
    return u;
  }
}

/** Soma de um leitor: hoje e o total da janela. */
export function somaDoLeitor(l: LeitorDeUso, dia: string): { hoje: Uso; total: Uso } {
  const hoje = usoZero();
  const total = usoZero();
  for (const r of l.registros.values()) {
    somar(total, r);
    if (r.dia === dia) somar(hoje, r);
  }
  return { hoje, total };
}

export interface ArquivoSubagente {
  agentId: string;
  file: string;
  description?: string;
  agentType?: string;
}

export interface FontesDeUso {
  /** o transcript da sessão e os dos subagentes dela; null se a sessão não existe */
  arquivosDeUso(id: string): { principal: string; subagentes: ArquivoSubagente[] } | null;
}

export interface ConsumoOpcoes {
  fuso?: string;
  janela?: number;
  agora?: () => number;
  /** de quanto em quanto tempo procura subagentes novos na pasta */
  subagentesMs?: number;
}

/** Junta os leitores de uma sessão e dos subagentes dela. */
export class Consumo {
  private leitores = new Map<string, { leitor: LeitorDeUso; usadoEm: number }>();
  private arquivos = new Map<string, { em: number; v: ReturnType<FontesDeUso['arquivosDeUso']> }>();
  private fuso: string;
  private janela: number;
  private agora: () => number;
  private subMs: number;
  private fontes: FontesDeUso;

  constructor(fontes: FontesDeUso, o: ConsumoOpcoes = {}) {
    this.fontes = fontes;
    this.fuso = o.fuso ?? FUSO;
    this.janela = o.janela ?? JANELA_BYTES;
    this.agora = o.agora ?? Date.now;
    this.subMs = o.subagentesMs ?? 5000;
  }

  private leitor(file: string, now: number): LeitorDeUso {
    let e = this.leitores.get(file);
    if (!e) {
      e = { leitor: new LeitorDeUso(file, this.janela, this.fuso), usadoEm: now };
      this.leitores.set(file, e);
    }
    e.usadoEm = now;
    e.leitor.atualizar();
    return e.leitor;
  }

  private arquivosDe(id: string, now: number) {
    const c = this.arquivos.get(id);
    if (c && now - c.em < this.subMs) return c.v;
    const v = this.fontes.arquivosDeUso(id);
    this.arquivos.set(id, { em: now, v });
    return v;
  }

  detalhe(id: string): ConsumoDetalhe | null {
    const now = this.agora();
    const arq = this.arquivosDe(id, now);
    if (!arq) return null;
    const dia = diaLocal(now, this.fuso);
    const principal = this.leitor(arq.principal, now);
    const subs = arq.subagentes.map((s) => ({ s, l: this.leitor(s.file, now) }));

    const pr = somaDoLeitor(principal, dia);
    const hoje = { ...pr.hoje };
    const total = { ...pr.total };
    const modelos = new Map<string, ConsumoModelo>();
    let custoHoje: number | undefined;
    let custoTotal: number | undefined;
    const desde = principal.ultimoPedidoEm || principal.ultimo()?.ts || 0;
    const ultimaVez = usoZero();
    const todos = [principal, ...subs.map((x) => x.l)];
    for (const l of todos) {
      for (const r of l.registros.values()) {
        let m = modelos.get(r.modelo);
        if (!m) {
          m = { modelo: r.modelo, hoje: usoZero(), total: usoZero() };
          modelos.set(r.modelo, m);
        }
        somar(m.total, r);
        const c = custoDe(r);
        if (c !== undefined) {
          m.custoTotal = (m.custoTotal ?? 0) + c;
          custoTotal = (custoTotal ?? 0) + c;
        }
        if (r.dia === dia) {
          somar(m.hoje, r);
          if (c !== undefined) {
            m.custoHoje = (m.custoHoje ?? 0) + c;
            custoHoje = (custoHoje ?? 0) + c;
          }
        }
        if (desde && r.ts >= desde) somar(ultimaVez, r);
      }
    }
    const subagentes: ConsumoSubagente[] = [];
    for (const { s, l } of subs) {
      if (!l.registros.size) continue;
      const t = somaDoLeitor(l, dia);
      somar(hoje, t.hoje);
      somar(total, t.total);
      const u = l.ultimo();
      subagentes.push({
        agentId: s.agentId,
        ...(s.description ? { descricao: s.description } : {}),
        ...(s.agentType ? { tipo: s.agentType } : {}),
        hoje: t.hoje,
        total: t.total,
        ...(u ? { contexto: contextoDe(u) } : {}),
      });
    }
    subagentes.sort((a, b) => totalDe(b.hoje) - totalDe(a.hoje) || totalDe(b.total) - totalDe(a.total));
    const ult = principal.ultimo();
    const primeiro = principal.primeiroTs();
    // a janela começou hoje (sem o arquivo inteiro): o que veio antes no dia não entrou
    const parcial = !principal.inteiro && primeiro !== undefined && diaLocal(primeiro, this.fuso) >= dia;
    return {
      sessionId: id,
      dia,
      hoje,
      total,
      principal: pr,
      porModelo: [...modelos.values()].sort((a, b) => totalDe(b.hoje) - totalDe(a.hoje) || totalDe(b.total) - totalDe(a.total)),
      ...(desde && totalDe(ultimaVez) ? { ultimaVez: { ...ultimaVez, desde } } : {}),
      ...(ult ? { contexto: contextoDe(ult), modeloAtual: ult.modelo } : {}),
      subagentes,
      ...(primeiro !== undefined ? { desde: primeiro } : {}),
      parcial,
      ...(custoHoje !== undefined ? { custoHoje } : {}),
      ...(custoTotal !== undefined ? { custoTotal } : {}),
    };
  }

  resumo(id: string): ConsumoResumo | undefined {
    const d = this.detalhe(id);
    if (!d) return undefined;
    return { hoje: totalDe(d.hoje), ...(d.contexto ? { contexto: d.contexto } : {}), ...(d.parcial ? { parcial: true } : {}) };
  }

  /** Esquece leitores parados há muito tempo (sessão que saiu da sala). */
  podar(maxIdadeMs = 15 * 60_000): void {
    const now = this.agora();
    for (const [f, e] of this.leitores) if (now - e.usadoEm > maxIdadeMs) this.leitores.delete(f);
    for (const [id, a] of this.arquivos) if (now - a.em > maxIdadeMs) this.arquivos.delete(id);
  }
}
