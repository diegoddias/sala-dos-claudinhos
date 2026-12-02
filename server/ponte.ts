// Fila de respostas da Sala para as sessões, entregue pelo mod sala-ponte.
// A fila e as respostas a perguntas com opções vão para disco a cada mudança (app.ts grava
// fila-<porta>.json), para sobreviver a um reinício do servidor. O texto nunca vai para log.

import { randomUUID } from 'node:crypto';
import { MAX_REPLY_CHARS } from './security.ts';
import { buildAnswers, type Question } from './pergunta.ts';
import { MAX_FILES_PER_REPLY, MAX_PENDING_UPLOADS, type Anexo } from './anexos.ts';
import type { Comando } from './comandos.ts';
import { parseEscolha, type Agente, type Escolha, type ModeloDaSessao } from './escolha.ts';
import { parseMedida } from './medida.ts';
import type { Medida } from '../shared/types.ts';

/**
 * na-fila: o mod ainda não pegou; aguardando: o mod pegou, mas a sessão está trabalhando e a vez
 * com essa resposta ainda não começou; entregue: o Claude está com ela (a vez começou com ela, ou
 * ela entrou no meio da vez, com "Entregar agora").
 */
export type ReplyStatus = 'na-fila' | 'aguardando' | 'entregue';

/** Como a resposta chegou ao Claude: abrindo uma vez, ou no meio da vez em andamento. */
export type DeliveryMode = 'vez' | 'no-meio';

export interface Reply {
  id: string;
  sessionId: string;
  text: string;
  status: ReplyStatus;
  createdAt: number;
  deliveredAt?: number;
  /** anexos guardados em disco; o mod entrega os caminhos */
  anexos?: Anexo[];
  /** "Entregar agora": com a sessão trabalhando, o mod põe a resposta no meio da vez */
  urgente?: true;
  /** quando o mod disse que pegou (aguardando a vez) */
  receivedAt?: number;
  /** como chegou ao Claude, quando o mod disse */
  como?: DeliveryMode;
  /** modelo, esforço e agente escolhidos na sala para esta resposta (ou fixados para a conversa) */
  escolha?: Escolha;
}

/**
 * aberta: esperando resposta (na sala ou no app); respondida: a sala respondeu e o mod ainda não
 * buscou; entregue: o mod entregou a resposta da sala ao Claude; respondida-no-app: alguém
 * respondeu no diálogo do app primeiro; cancelada: o diálogo foi fechado ou a vez interrompida.
 */
export type QuestionStatus = 'aberta' | 'respondida' | 'entregue' | 'respondida-no-app' | 'cancelada';

export interface PendingQuestion {
  toolUseId: string;
  questions: Question[];
  status: QuestionStatus;
  createdAt: number;
  answeredAt?: number;
  /** o que a sala respondeu, no formato do AskUserQuestion */
  answers?: Record<string, string>;
}

export interface PonteStatus {
  conectada: boolean;
  /** a sessão está no meio de uma vez, segundo o mod (só com a ponte conectada) */
  ocupada?: boolean;
  ultimoContato?: number;
  /** `presa`: na fila há mais de um minuto com a ponte conectada (mod antigo; precisa de /reload-plugins) */
  respostas: Array<Omit<Reply, 'sessionId'> & { presa?: true }>;
  /** a pergunta com opções que o mod publicou, quando houver */
  pergunta?: PendingQuestion;
  /** o modelo da sessão segundo o mod, e o que a sala fixou para a conversa */
  modelo?: ModeloDaSessao;
}

/** Como o mod diz que a pergunta acabou. */
export type QuestionEnd = 'sala' | 'app' | 'cancelada';

export const MAX_PENDING_PER_SESSION = 5;
const HISTORY_PER_SESSION = 20;
export const CONNECTED_WINDOW_MS = 10_000;
/** Sem o mod perguntar pela resposta há esse tempo, a pergunta aberta some da sala. */
export const QUESTION_STALE_MS = 30_000;
/** Por quanto tempo a sala ainda mostra como a pergunta acabou. */
const QUESTION_KEEP_CLOSED_MS = 10 * 60_000;
/**
 * Por quanto tempo depois do último contato do mod a sessão continua na sala.
 * Evita que ela pisque quando o servidor reinicia ou a sessão fica um tempo quieta.
 */
export const BRIDGE_GRACE_MS = 10 * 60_000;
/** Entregues continuam guardadas esse tempo (para a sala mostrar "entregue"), depois saem. */
export const DELIVERED_KEEP_MS = 60 * 60_000;
/**
 * Na fila há mais que isso com a ponte conectada: o mod consulta mas não entrega. É o mod antigo,
 * que não entende o formato novo de resposta; a conversa precisa do /reload-plugins.
 */
export const STUCK_MS = 60_000;

/** O que vai para fila-<porta>.json. */
export interface FilaSalva {
  versao: 1;
  respostas: Reply[];
  perguntas: Record<string, PendingQuestion & { lastPoll: number }>;
  /** a última medida do plano de cada sessão (limites, contexto, custo) */
  medidas?: Record<string, Medida>;
}

/** Resumo sem texto que vai pelo SSE. `pergunta`: o id da pergunta aberta para a sala responder. */
export interface PonteSummary {
  conectada: boolean;
  naFila: number;
  pergunta?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class Ponte {
  private replies = new Map<string, Reply[]>();
  private lastSeen = new Map<string, number>();
  private questions = new Map<string, PendingQuestion & { lastPoll: number }>();
  /** anexos enviados e ainda não usados numa resposta */
  private uploads = new Map<string, Anexo[]>();
  /** comandos e skills que o mod disse que a sessão tem */
  private commands = new Map<string, Comando[]>();
  /** a sessão estava numa vez na última consulta do mod */
  private busy = new Map<string, boolean>();
  /** agentes que a sessão oferece, segundo o mod */
  private agents = new Map<string, Agente[]>();
  /** modelo da sessão e o fixado, segundo o mod */
  private models = new Map<string, ModeloDaSessao>();
  /** a última medida do plano de cada sessão, segundo o mod */
  private medidas = new Map<string, Medida>();
  private now: () => number;
  /** Chamado a cada mudança na fila ou nas perguntas (o app grava em disco). */
  onChange: () => void = () => {};
  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private changed(): void {
    try {
      this.onChange();
    } catch {
      /* gravar é melhor-esforço; a fila em memória segue valendo */
    }
  }

  /** O mod disse, ao consultar, se a sessão está no meio de uma vez. */
  setBusy(sessionId: string, ocupada: boolean): void {
    this.busy.set(sessionId, ocupada);
  }

  /** Tira as entregues há mais de uma hora. true = mudou algo. */
  prune(): boolean {
    const now = this.now();
    let changed = false;
    for (const [id, list] of this.replies) {
      const keep = list.filter((r) => r.status !== 'entregue' || now - (r.deliveredAt ?? r.createdAt) <= DELIVERED_KEEP_MS);
      if (keep.length !== list.length) {
        changed = true;
        if (keep.length) this.replies.set(id, keep);
        else this.replies.delete(id);
      }
    }
    return changed;
  }

  /** Fila (na fila + entregues da última hora) e perguntas ainda em aberto, para gravar. */
  saveState(): FilaSalva {
    this.prune();
    const respostas: Reply[] = [];
    for (const list of this.replies.values()) respostas.push(...list.map((r) => ({ ...r })));
    const perguntas: FilaSalva['perguntas'] = {};
    for (const [id, q] of this.questions) if (q.status === 'aberta' || q.status === 'respondida') perguntas[id] = { ...q };
    const medidas: Record<string, Medida> = {};
    for (const [id, m] of this.medidas) medidas[id] = m;
    return { versao: 1, respostas, perguntas, ...(this.medidas.size ? { medidas } : {}) };
  }

  /** Recupera o que foi gravado. Qualquer item fora do formato é ignorado (o resto entra). */
  loadState(saved: unknown): void {
    if (!saved || typeof saved !== 'object') return;
    const o = saved as Record<string, unknown>;
    if (Array.isArray(o.respostas)) {
      for (const raw of o.respostas) {
        const r = validReply(raw);
        if (!r) continue;
        const list = this.replies.get(r.sessionId) ?? [];
        if (list.some((x) => x.id === r.id)) continue;
        list.push(r);
        this.replies.set(r.sessionId, list);
      }
      for (const list of this.replies.values()) list.sort((a, b) => a.createdAt - b.createdAt);
    }
    if (o.perguntas && typeof o.perguntas === 'object' && !Array.isArray(o.perguntas)) {
      for (const [id, raw] of Object.entries(o.perguntas as Record<string, unknown>)) {
        const q = validQuestion(raw);
        if (Ponte.validSessionId(id) && q && !this.questions.has(id)) this.questions.set(id, q);
      }
    }
    if (o.medidas && typeof o.medidas === 'object' && !Array.isArray(o.medidas)) {
      for (const [id, raw] of Object.entries(o.medidas as Record<string, unknown>)) {
        if (!Ponte.validSessionId(id) || this.medidas.has(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const m = parseMedida(raw as Record<string, unknown>);
        if (m) this.medidas.set(id, m);
      }
    }
    this.prune();
  }

  /** O mod mandou uma medida nova. Uma mais antiga que a guardada é ignorada. */
  setMedida(sessionId: string, m: Medida): boolean {
    const cur = this.medidas.get(sessionId);
    if (cur && cur.measuredAt > m.measuredAt) return false;
    this.medidas.set(sessionId, m);
    this.changed();
    return true;
  }

  medidaOf(sessionId: string): Medida | undefined {
    return this.medidas.get(sessionId);
  }

  static validSessionId(id: unknown): id is string {
    return typeof id === 'string' && UUID.test(id);
  }

  /** O mod se apresentou ou consultou a fila. */
  touch(sessionId: string): void {
    this.lastSeen.set(sessionId, this.now());
  }

  /** Último contato do mod (registrar ou consultar), em ms. */
  lastContact(sessionId: string): number | undefined {
    return this.lastSeen.get(sessionId);
  }

  /** O mod falou dentro do período de graça. */
  recent(sessionId: string, graceMs = BRIDGE_GRACE_MS): boolean {
    const t = this.lastSeen.get(sessionId);
    return t !== undefined && this.now() - t <= graceMs;
  }

  /** Contatos dentro do período de graça, para gravar em disco e sobreviver a um reinício. */
  contacts(graceMs = BRIDGE_GRACE_MS): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, t] of this.lastSeen) if (this.now() - t <= graceMs) out[id] = t;
    return out;
  }

  /** Recupera contatos gravados (só ids válidos, só o que ainda está no período de graça). */
  restore(saved: unknown, graceMs = BRIDGE_GRACE_MS): void {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    for (const [id, t] of Object.entries(saved as Record<string, unknown>)) {
      if (!Ponte.validSessionId(id) || typeof t !== 'number' || !Number.isFinite(t)) continue;
      if (t > this.now() || this.now() - t > graceMs) continue;
      if ((this.lastSeen.get(id) ?? 0) < t) this.lastSeen.set(id, t);
    }
  }

  connected(sessionId: string): boolean {
    const t = this.lastSeen.get(sessionId);
    return t !== undefined && this.now() - t <= CONNECTED_WINDOW_MS;
  }

  /** Um anexo foi gravado: fica esperando a resposta que o usar. */
  addUpload(sessionId: string, anexo: Anexo): { ok: true } | { ok: false; erro: string } {
    const list = this.uploads.get(sessionId) ?? [];
    if (list.length >= MAX_PENDING_UPLOADS) return { ok: false, erro: `já há ${MAX_PENDING_UPLOADS} anexos esperando resposta nessa sessão` };
    list.push(anexo);
    this.uploads.set(sessionId, list);
    return { ok: true };
  }

  /** Há vaga para mais um anexo pendente? (conferido antes de gravar no disco) */
  canUpload(sessionId: string): boolean {
    return (this.uploads.get(sessionId)?.length ?? 0) < MAX_PENDING_UPLOADS;
  }

  enqueue(
    sessionId: string,
    text: unknown,
    anexoIds: unknown = [],
    urgente: unknown = false,
    escolhaRaw: unknown = undefined,
  ): { ok: true; reply: Reply } | { ok: false; erro: string } {
    const escolha = parseEscolha(escolhaRaw);
    if (escolha === null) return { ok: false, erro: 'modelo, esforço ou agente fora do formato' };
    if (typeof text !== 'string') return { ok: false, erro: 'escreva alguma coisa' };
    if (!Array.isArray(anexoIds) || anexoIds.some((x) => typeof x !== 'string')) return { ok: false, erro: 'anexos fora do formato' };
    if (anexoIds.length > MAX_FILES_PER_REPLY) return { ok: false, erro: `no máximo ${MAX_FILES_PER_REPLY} anexos por resposta` };
    // só fixar (ou soltar) o modelo da conversa, sem texto: vale, o mod aplica e nada é enviado ao Claude
    if (!text.trim() && !anexoIds.length && !escolha?.fixar) return { ok: false, erro: 'escreva alguma coisa' };
    if (typeof urgente !== 'boolean') return { ok: false, erro: 'urgente fora do formato' };
    if (text.length > MAX_REPLY_CHARS) return { ok: false, erro: `resposta maior que ${MAX_REPLY_CHARS} caracteres` };
    const pendingUploads = this.uploads.get(sessionId) ?? [];
    const anexos: Anexo[] = [];
    for (const id of new Set(anexoIds as string[])) {
      const a = pendingUploads.find((u) => u.id === id);
      if (!a) return { ok: false, erro: 'anexo não encontrado; envie o arquivo de novo' };
      anexos.push(a);
    }
    const list = this.replies.get(sessionId) ?? [];
    if (list.filter((r) => r.status !== 'entregue').length >= MAX_PENDING_PER_SESSION) {
      return { ok: false, erro: `já há ${MAX_PENDING_PER_SESSION} respostas esperando entrega nessa sessão` };
    }
    if (anexos.length) this.uploads.set(sessionId, pendingUploads.filter((u) => !anexos.includes(u)));
    const reply: Reply = {
      id: randomUUID(),
      sessionId,
      text,
      status: 'na-fila',
      createdAt: this.now(),
      ...(anexos.length ? { anexos } : {}),
      ...(urgente ? { urgente: true as const } : {}),
      ...(escolha ? { escolha } : {}),
    };
    list.push(reply);
    // guarda só o histórico recente; as da fila nunca saem
    while (list.length > HISTORY_PER_SESSION) {
      const i = list.findIndex((r) => r.status === 'entregue');
      if (i < 0) break;
      list.splice(i, 1);
    }
    this.replies.set(sessionId, list);
    this.changed();
    return { ok: true, reply };
  }

  /**
   * O que o mod ainda tem de entregar: na fila e aguardando a vez (para ele ver quando uma que
   * esperava vira urgente). Ele não entrega duas vezes: guarda os ids que já mandou.
   */
  pending(sessionId: string): Array<{ id: string; text: string; anexos?: Array<{ nome: string; caminho: string }>; urgente?: true } & Partial<Escolha>> {
    return (this.replies.get(sessionId) ?? [])
      .filter((r) => r.status !== 'entregue')
      .map((r) => ({
        id: r.id,
        text: r.text,
        ...(r.anexos ? { anexos: r.anexos.map((a) => ({ nome: a.nome, caminho: a.caminho })) } : {}),
        ...(r.urgente ? { urgente: true as const } : {}),
        ...(r.escolha ?? {}),
      }));
  }

  /** O mod pegou a resposta, mas a vez dela ainda não começou. Idempotente; entregue fica entregue. */
  receive(sessionId: string, id: unknown): boolean {
    const r = (this.replies.get(sessionId) ?? []).find((x) => x.id === id);
    if (!r) return false;
    if (r.status === 'na-fila') {
      r.status = 'aguardando';
      r.receivedAt = this.now();
      this.changed();
    }
    return true;
  }

  /** "Entregar agora" numa resposta que ainda não chegou ao Claude. Já entregue: 409. */
  urge(sessionId: string, id: unknown): { ok: true; reply: Reply } | { ok: false; status: number; erro: string } {
    const r = (this.replies.get(sessionId) ?? []).find((x) => x.id === id);
    if (!r) return { ok: false, status: 404, erro: 'resposta não encontrada' };
    if (r.status === 'entregue') return { ok: false, status: 409, erro: 'essa resposta já foi entregue' };
    if (!r.urgente) {
      r.urgente = true;
      this.changed();
    }
    return { ok: true, reply: r };
  }

  setCommands(sessionId: string, list: Comando[]): void {
    this.commands.set(sessionId, list);
  }

  commandsOf(sessionId: string): Comando[] | undefined {
    return this.commands.get(sessionId);
  }

  /** Um anexo desta sessão (numa resposta ou ainda esperando uma), pelo id. */
  attachmentOf(sessionId: string, anexoId: unknown): Anexo | undefined {
    if (typeof anexoId !== 'string' || !UUID.test(anexoId)) return undefined;
    for (const r of this.replies.get(sessionId) ?? []) {
      const a = r.anexos?.find((x) => x.id === anexoId);
      if (a) return a;
    }
    return this.uploads.get(sessionId)?.find((x) => x.id === anexoId);
  }

  setAgents(sessionId: string, list: Agente[]): void {
    this.agents.set(sessionId, list);
  }

  agentsOf(sessionId: string): Agente[] | undefined {
    return this.agents.get(sessionId);
  }

  /** O mod disse, ao consultar, o modelo da sessão e o que está fixado. */
  setModel(sessionId: string, m: ModeloDaSessao | undefined): void {
    if (m) this.models.set(sessionId, m);
  }

  /** Confirmação do mod. Idempotente: confirmar de novo não muda nada. */
  ack(sessionId: string, id: unknown, como?: unknown): boolean {
    const r = (this.replies.get(sessionId) ?? []).find((x) => x.id === id);
    if (!r) return false;
    if (r.status !== 'entregue') {
      r.status = 'entregue';
      r.deliveredAt = this.now();
      if (como === 'vez' || como === 'no-meio') r.como = como;
      this.changed();
    }
    return true;
  }

  /**
   * O mod publicou uma pergunta. Uma por sessão: a nova toma o lugar da anterior. Publicar de novo
   * a mesma (o mod recarregou) mantém a resposta que a sala já tiver dado.
   */
  openQuestion(sessionId: string, toolUseId: string, questions: Question[]): PendingQuestion {
    const now = this.now();
    const cur = this.questions.get(sessionId);
    if (cur && cur.toolUseId === toolUseId && (cur.status === 'aberta' || cur.status === 'respondida')) {
      cur.lastPoll = now;
      return cur;
    }
    const q = { toolUseId, questions, status: 'aberta' as const, createdAt: now, lastPoll: now };
    this.questions.set(sessionId, q);
    this.changed();
    return q;
  }

  /** A pergunta como a sala deve vê-la: aberta só enquanto o mod continua perguntando. */
  question(sessionId: string): PendingQuestion | undefined {
    const q = this.questions.get(sessionId);
    if (!q) return undefined;
    const now = this.now();
    const open = q.status === 'aberta' || q.status === 'respondida';
    if (open && now - q.lastPoll > QUESTION_STALE_MS) return undefined;
    if (!open && now - (q.answeredAt ?? q.createdAt) > QUESTION_KEEP_CLOSED_MS) return undefined;
    const { lastPoll: _l, ...out } = q;
    return out;
  }

  /**
   * O mod pergunta se a sala respondeu. `encerrada`: o servidor não conhece mais essa pergunta
   * (reiniciou, outra tomou o lugar, ou já acabou), e o mod fica só com o diálogo.
   */
  pollQuestion(sessionId: string, toolUseId: string): { answers?: Record<string, string>; encerrada?: true } {
    const q = this.questions.get(sessionId);
    if (!q || q.toolUseId !== toolUseId || (q.status !== 'aberta' && q.status !== 'respondida')) return { encerrada: true };
    q.lastPoll = this.now();
    return q.status === 'respondida' && q.answers ? { answers: q.answers } : {};
  }

  /** A sala responde. Só vale para a pergunta aberta dessa sessão, com o mod ainda esperando. */
  answerQuestion(sessionId: string, toolUseId: unknown, given: unknown): { ok: true } | { ok: false; status: number; erro: string } {
    const q = this.questions.get(sessionId);
    if (!q || q.toolUseId !== toolUseId || !this.question(sessionId)) return { ok: false, status: 404, erro: 'essa pergunta não está mais aberta' };
    if (q.status !== 'aberta') return { ok: false, status: 409, erro: 'essa pergunta já foi respondida' };
    const r = buildAnswers(q.questions, given);
    if (!r.ok) return { ok: false, status: 400, erro: r.erro };
    q.status = 'respondida';
    q.answers = r.answers;
    q.answeredAt = this.now();
    this.changed();
    return { ok: true };
  }

  /** O mod diz como a pergunta acabou. */
  closeQuestion(sessionId: string, toolUseId: string, how: QuestionEnd): boolean {
    const q = this.questions.get(sessionId);
    if (!q || q.toolUseId !== toolUseId) return false;
    if (q.status !== 'aberta' && q.status !== 'respondida') return true;
    if (how === 'sala' && q.status === 'respondida') q.status = 'entregue';
    else if (how === 'app') {
      q.status = 'respondida-no-app';
      delete q.answers;
    } else {
      q.status = 'cancelada';
      delete q.answers;
    }
    q.answeredAt = this.now();
    this.changed();
    return true;
  }

  status(sessionId: string): PonteStatus {
    const pergunta = this.question(sessionId);
    const conectada = this.connected(sessionId);
    const now = this.now();
    const ocupada = this.busy.get(sessionId);
    return {
      conectada,
      ...(conectada && ocupada !== undefined ? { ocupada } : {}),
      ultimoContato: this.lastSeen.get(sessionId),
      respostas: (this.replies.get(sessionId) ?? []).map(({ sessionId: _s, ...r }) =>
        conectada && r.status === 'na-fila' && now - r.createdAt > STUCK_MS ? { ...r, presa: true as const } : r,
      ),
      ...(pergunta ? { pergunta } : {}),
      ...(conectada && this.models.has(sessionId) ? { modelo: this.models.get(sessionId)! } : {}),
    };
  }

  /** Resumo sem texto, para o SSE: quem tem ponte e quantas na fila. */
  summary(include: (id: string) => boolean = () => true): Record<string, PonteSummary> {
    const out: Record<string, PonteSummary> = {};
    const ids = new Set([...this.lastSeen.keys(), ...this.replies.keys(), ...this.questions.keys()]);
    for (const id of ids) {
      if (!include(id)) continue;
      const q = this.question(id);
      out[id] = { conectada: this.connected(id), naFila: this.pending(id).length, pergunta: q?.status === 'aberta' ? q.toolUseId : undefined };
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Leitura do arquivo da fila: só o formato esperado entra.

const str = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function validAnexo(v: unknown): Anexo | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Record<string, unknown>;
  if (!str(a.id) || !str(a.nome) || !str(a.caminho, 1000) || !str(a.tipo) || typeof a.tamanho !== 'number') return null;
  return { id: a.id, nome: a.nome, caminho: a.caminho, tamanho: a.tamanho, tipo: a.tipo, ...(time(a.criadoEm) ? { criadoEm: a.criadoEm } : {}) };
}

function validReply(v: unknown): Reply | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (!UUID.test(String(r.id)) || !Ponte.validSessionId(r.sessionId)) return null;
  if (typeof r.text !== 'string' || r.text.length > MAX_REPLY_CHARS) return null;
  if (r.status !== 'na-fila' && r.status !== 'aguardando' && r.status !== 'entregue') return null;
  if (!time(r.createdAt)) return null;
  if (r.status === 'entregue' && !time(r.deliveredAt)) return null;
  let anexos: Anexo[] | undefined;
  if (r.anexos !== undefined) {
    if (!Array.isArray(r.anexos) || r.anexos.length > MAX_FILES_PER_REPLY) return null;
    anexos = [];
    for (const a of r.anexos) {
      const ok = validAnexo(a);
      if (!ok) return null;
      anexos.push(ok);
    }
  }
  const escolha = r.escolha === undefined ? undefined : parseEscolha(r.escolha);
  if (escolha === null) return null;
  if (!r.text.trim() && !anexos?.length && !escolha?.fixar) return null;
  return {
    id: r.id as string,
    sessionId: r.sessionId,
    text: r.text,
    status: r.status,
    createdAt: r.createdAt,
    ...(r.status === 'entregue' ? { deliveredAt: r.deliveredAt as number } : {}),
    ...(anexos?.length ? { anexos } : {}),
    ...(r.urgente === true ? { urgente: true as const } : {}),
    ...(time(r.receivedAt) ? { receivedAt: r.receivedAt } : {}),
    ...(r.status === 'entregue' && (r.como === 'vez' || r.como === 'no-meio') ? { como: r.como } : {}),
    ...(escolha ? { escolha } : {}),
  };
}

function validQuestion(v: unknown): (PendingQuestion & { lastPoll: number }) | null {
  if (!v || typeof v !== 'object') return null;
  const q = v as Record<string, unknown>;
  if (!str(q.toolUseId) || !Array.isArray(q.questions) || !q.questions.length) return null;
  if (q.status !== 'aberta' && q.status !== 'respondida') return null;
  if (!time(q.createdAt)) return null;
  for (const item of q.questions) {
    if (!item || typeof item !== 'object') return null;
    const it = item as Record<string, unknown>;
    if (typeof it.question !== 'string' || !Array.isArray(it.options)) return null;
  }
  let answers: Record<string, string> | undefined;
  if (q.status === 'respondida') {
    if (!q.answers || typeof q.answers !== 'object' || Array.isArray(q.answers)) return null;
    answers = {};
    for (const [k, val] of Object.entries(q.answers as Record<string, unknown>)) {
      if (typeof val !== 'string') return null;
      answers[k] = val;
    }
  }
  return {
    toolUseId: q.toolUseId,
    questions: q.questions as Question[],
    status: q.status,
    createdAt: q.createdAt,
    lastPoll: time(q.lastPoll) ? q.lastPoll : q.createdAt,
    ...(time(q.answeredAt) ? { answeredAt: q.answeredAt } : {}),
    ...(answers ? { answers } : {}),
  };
}
