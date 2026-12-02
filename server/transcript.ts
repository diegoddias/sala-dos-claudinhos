// Leitura pura de transcripts JSONL do Claude Code: estado, subagentes, títulos e mensagens.
// Nada aqui toca em disco; o chamador entrega as linhas (normalmente o final do arquivo).

import type { Activity, ChatMessage, Festa, OpenQuestion, SessionState, SubagentInfo, TipoFesta, UsoDeNavegador } from '../shared/types.ts';
import { navegadorDaFerramenta } from '../shared/types.ts';

// deno-lint-ignore no-explicit-any
type Json = any;

export interface Entry {
  raw: Json;
  type: string;
  ts: number; // 0 quando a linha não tem timestamp
}

export function parseLines(lines: string[]): Entry[] {
  const out: Entry[] = [];
  for (const line of lines) {
    if (!line || line[0] !== '{') continue;
    let raw: Json;
    try {
      raw = JSON.parse(line);
    } catch {
      continue; // linha cortada ou em escrita
    }
    if (!raw || typeof raw.type !== 'string') continue;
    const ts = typeof raw.timestamp === 'string' ? Date.parse(raw.timestamp) || 0 : 0;
    out.push({ raw, type: raw.type, ts });
  }
  return out;
}

/** Corta um buffer lido do meio do arquivo em linhas completas. */
export function splitCompleteLines(text: string, startsAtFileBeginning: boolean): string[] {
  const lines = text.split('\n');
  if (!startsAtFileBeginning) lines.shift(); // primeira linha pode estar pela metade
  return lines.map((l) => l.replace(/\r$/, '')).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Títulos

export interface TitleHints {
  customTitle?: string;
  aiTitle?: string;
  agentName?: string;
  lastPrompt?: string;
  firstUserText?: string;
  cwd?: string;
  gitBranch?: string;
}

export function collectTitleHints(entries: Entry[]): TitleHints {
  const h: TitleHints = {};
  for (const e of entries) {
    const r = e.raw;
    if (e.type === 'custom-title' && typeof r.customTitle === 'string' && r.customTitle.trim()) h.customTitle = r.customTitle.trim();
    else if (e.type === 'ai-title' && typeof r.aiTitle === 'string' && r.aiTitle.trim()) h.aiTitle = r.aiTitle.trim();
    else if (e.type === 'agent-name' && typeof r.agentName === 'string' && r.agentName.trim()) h.agentName = r.agentName.trim();
    else if (e.type === 'last-prompt' && typeof r.lastPrompt === 'string' && r.lastPrompt.trim()) h.lastPrompt = r.lastPrompt.trim();
    if (typeof r.cwd === 'string') h.cwd = r.cwd;
    if (typeof r.gitBranch === 'string' && r.gitBranch) h.gitBranch = r.gitBranch;
    if (!h.firstUserText && e.type === 'user' && !r.isMeta && !r.toolUseResult) {
      const t = humanText(r);
      if (t && !t.startsWith('<')) h.firstUserText = t;
    }
  }
  return h;
}

export function snippet(text: string, max = 48): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1).trimEnd() + '…' : one;
}

// ---------------------------------------------------------------------------
// Estado

export interface StateOptions {
  now: number;
  /** mtime do arquivo; conta como atividade quando é mais novo que o último timestamp */
  fileMtime?: number;
  /** espera pela resposta do modelo ainda conta como trabalho até aqui (ms) */
  modelWindowMs?: number;
  /** ferramenta rápida parada há mais que isso provavelmente espera permissão (ms) */
  permissionAfterMs?: number;
  /** ferramenta longa (Bash, Agent síncrono...) conta como trabalho até aqui (ms) */
  longToolWindowMs?: number;
  /** pergunta ou permissão sem resposta há mais que isso deixa de chamar atenção (ms) */
  doubtExpiresMs?: number;
  /** subagente em segundo plano sem sinal há mais que isso é dado como encerrado (ms) */
  backgroundAgentStaleMs?: number;
}

export interface PendingTool {
  id: string;
  name: string;
  ts: number;
  input: Json;
}

/** O texto de um tool_result (string ou blocos de texto). */
function textoDoResultado(b: { content?: unknown }): string {
  const c = b.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((x) => (x && typeof x === 'object' && typeof (x as { text?: unknown }).text === 'string' ? (x as { text: string }).text : '')).join(' ');
  return '';
}

export interface DerivedState {
  state: SessionState;
  reason: string;
  lastActivity: number;
  subagents: SubagentInfo[];
  openQuestions?: OpenQuestion[];
  activity?: Activity;
  filesTouched: string[];
  /** fim da última vez completa do assistente que terminou com texto (ms), se está no trecho lido */
  ultimaRespostaEm?: number;
  /** o último uso de navegador (Chrome ou o do app) no trecho lido */
  navegador?: UsoDeNavegador;
  /** o último commit, push ou teste que passou, no trecho lido */
  festa?: Festa;
  /** a última ferramenta que voltou com erro, no trecho lido */
  tropeco?: { em: number };
}

const END_REASONS = new Set(['end_turn', 'stop_sequence', 'max_tokens', 'refusal']);

const AGENT_TOOLS = new Set(['Agent', 'Task']);
const QUESTION_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const LONG_TOOLS = new Set([
  'Bash', 'PowerShell', 'Agent', 'Task', 'Monitor', 'WebFetch', 'WebSearch', 'Skill', 'Workflow', 'Artifact',
]);
const DONE_STATUSES = /^(completed|failed|killed|stopped|cancelled|canceled|error|timeout)$/i;

function contentBlocks(r: Json): Json[] {
  const c = r?.message?.content;
  return Array.isArray(c) ? c : [];
}

/** Texto digitado por gente (ou notificação) numa entrada user; '' para tool_result. */
export function humanText(r: Json): string {
  const c = r?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    if (c.some((b: Json) => b?.type === 'tool_result')) return '';
    return c.filter((b: Json) => b?.type === 'text' && typeof b.text === 'string').map((b: Json) => b.text).join('\n');
  }
  return '';
}

export function parseTaskNotifications(text: string): Array<{ toolUseId?: string; taskId?: string; status?: string }> {
  const out: Array<{ toolUseId?: string; taskId?: string; status?: string }> = [];
  const re = /<task-notification>([\s\S]*?)<\/task-notification>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const body = m[1];
    const pick = (tag: string) => body.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1]?.trim();
    out.push({ toolUseId: pick('tool-use-id'), taskId: pick('task-id'), status: pick('status') });
  }
  return out;
}

/** Heurística: a última fala do assistente termina pedindo algo ao usuário? */
export function endsWithQuestion(text: string): boolean {
  if (!text) return false;
  let t = text.replace(/```[\s\S]*?```/g, ' ').trim();
  if (!t) return false;
  const paragraphs = t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const last = paragraphs[paragraphs.length - 1] ?? '';
  const lastLine = last.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '';
  const clean = (s: string) => s.replace(/[*_`)\]"'”»]+$/g, '').trim();
  if (clean(lastLine).endsWith('?')) return true;
  // "Quer que eu...? Se sim, ..." — pergunta direta no último parágrafo
  if (/\?/.test(last) && /(^|[\s(])(quer|queres|posso|prefere|confirma|devo|pode|podemos|sigo|seguimos|faço|aplico|publico|mando|shall i|should i|do you want|want me to|can i)\b/i.test(last)) {
    return true;
  }
  return false;
}

export function questionsOf(input: Json): OpenQuestion[] {
  if (!input || !Array.isArray(input.questions)) return [];
  return input.questions
    .filter((q: Json) => q && typeof q.question === 'string')
    .slice(0, 6)
    .map((q: Json) => ({
      question: snippet(q.question, 400),
      options: Array.isArray(q.options)
        ? q.options.map((o: Json) => (typeof o === 'string' ? o : typeof o?.label === 'string' ? o.label : '')).filter(Boolean).slice(0, 8).map((o: string) => snippet(o, 120))
        : [],
    }));
}

const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

export function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

/** Traduz um tool_use no que o claudinho mostra (ícone + frase). */
export function classifyActivity(name: string, input: Json): Activity {
  const i = input && typeof input === 'object' ? input : {};
  if (EDIT_TOOLS.has(name)) {
    const f = String(i.file_path ?? i.notebook_path ?? '');
    return { kind: 'editando', label: f ? `editando ${baseName(f)}` : 'editando', detail: f || undefined, tool: name };
  }
  if (READ_TOOLS.has(name)) {
    const what = String(i.file_path ?? i.pattern ?? i.path ?? '');
    const short = i.file_path ? baseName(String(i.file_path)) : snippet(what, 40);
    return { kind: 'lendo', label: short ? `lendo ${short}` : 'lendo', detail: what || undefined, tool: name };
  }
  if (SHELL_TOOLS.has(name)) {
    const cmd = String(i.command ?? '');
    const detail = snippet(cmd, 200) || undefined;
    const c = cmd.toLowerCase();
    const short = snippet(String(i.description ?? cmd), 48);
    if (i.run_in_background === true) return { kind: 'esperando', label: `em segundo plano: ${short}`, detail, tool: name };
    if (/\bgit\s+push\b/.test(c)) return { kind: 'push', label: 'git push', detail, tool: name };
    if (/\bgit\s+commit\b/.test(c)) return { kind: 'commit', label: 'git commit', detail, tool: name };
    if (/\b(vitest|jest|pytest|mocha|playwright\s+test|dotnet\s+test|go\s+test|cargo\s+test|(npm|pnpm|yarn|bun)\s+(run\s+)?test)\b/.test(c)) {
      return { kind: 'testes', label: `testes: ${short}`, detail, tool: name };
    }
    if (/\b((npm|pnpm|yarn|bun)\s+(run\s+)?build|vite\s+build|tsc|dotnet\s+(build|publish)|msbuild|cargo\s+build|go\s+build|mvn|gradle|make|docker\s+build)\b/.test(c)) {
      return { kind: 'build', label: `build: ${short}`, detail, tool: name };
    }
    return { kind: 'terminal', label: short ? `terminal: ${short}` : 'terminal', detail, tool: name };
  }
  if (AGENT_TOOLS.has(name)) return { kind: 'agentes', label: `chamou agente: ${snippet(String(i.description ?? 'subagente'), 40)}`, tool: name };
  if (name === 'WebFetch' || name === 'WebSearch') {
    const what = String(i.url ?? i.query ?? '');
    return { kind: 'web', label: name === 'WebSearch' ? 'pesquisando na web' : 'lendo na web', detail: snippet(what, 200) || undefined, tool: name };
  }
  if (name === 'Monitor' || name === 'TaskOutput' || name === 'BashOutput') return { kind: 'esperando', label: 'esperando uma tarefa', tool: name };
  return { kind: 'outra', label: snippet(name, 40), tool: name };
}

/** Resultado que não é falha da ferramenta: a pessoa recusou ou interrompeu. */
const RECUSA = /^\s*(\[Request interrupted|The user doesn't want to proceed|User rejected|Permission to use .* (was|has been) denied)/i;
/** Saída de teste que falhou mesmo com o comando saindo bem (ex.: `npm test | tail`). */
const TESTE_FALHOU = /\b[1-9]\d* (failed|failing|failures?|errors?)\b|^\s*FAIL\b|\bTests? failed\b/im;

/**
 * O que um resultado de ferramenta vale para a sala: commit, push ou testes que passaram (confete), erro
 * (fumacinha) ou nada. Só o terminal comemora; erro vale de qualquer ferramenta, menos recusa da pessoa.
 */
export function comemoracaoDe(nome: string, input: Json, resultado: { is_error?: unknown; content?: unknown }): TipoFesta | 'erro' | null {
  const texto = textoDoResultado(resultado);
  if (resultado.is_error === true) return RECUSA.test(texto) ? null : 'erro';
  if (!SHELL_TOOLS.has(nome)) return null;
  const kind = classifyActivity(nome, input).kind;
  if (kind === 'push' || kind === 'commit') return kind;
  if (kind === 'testes') return TESTE_FALHOU.test(texto) ? null : 'testes';
  return null;
}

function summarizeAgent(p: PendingTool, background: boolean, agentId?: string): SubagentInfo {
  const input = p.input ?? {};
  return {
    toolUseId: p.id,
    agentId,
    description: typeof input.description === 'string' && input.description ? input.description : 'subagente',
    agentType: typeof input.subagent_type === 'string' ? input.subagent_type : undefined,
    background,
  };
}

export function deriveState(entries: Entry[], opts: StateOptions): DerivedState {
  const now = opts.now;
  const modelWindow = opts.modelWindowMs ?? 180_000;
  const permissionAfter = opts.permissionAfterMs ?? 45_000;
  const longWindow = opts.longToolWindowMs ?? 10 * 60_000;
  const doubtExpires = opts.doubtExpiresMs ?? 6 * 3600_000;
  const bgStale = opts.backgroundAgentStaleMs ?? 2 * 3600_000;

  const pending = new Map<string, PendingTool>();
  const background = new Map<string, { tool: PendingTool; agentId?: string }>();
  let lastTs = 0;
  let last: 'none' | 'assistant_end' | 'assistant_partial' | 'assistant_tool' | 'user' | 'tool_result' | 'interrupted' = 'none';
  let lastAssistantText = '';
  /** o passo atual (desde o último prompt ou tool_result) já escreveu texto para a pessoa */
  let stepHasText = false;
  let ultimaRespostaEm: number | undefined;
  let lastTool: PendingTool | null = null;
  let navegador: UsoDeNavegador | undefined;
  let festa: Festa | undefined;
  let tropeco: { em: number } | undefined;
  const files: string[] = [];
  const bgShell = new Map<string, PendingTool>();

  const finishTask = (toolUseId?: string, status?: string) => {
    if (!toolUseId) return;
    if (status && !DONE_STATUSES.test(status)) return;
    background.delete(toolUseId);
    bgShell.delete(toolUseId);
  };

  for (const e of entries) {
    const r = e.raw;
    if (e.ts > lastTs) lastTs = e.ts;

    if (e.type === 'assistant') {
      if (r.isSidechain) continue;
      // "No response requested." e erros da API: o app escreve, não é o modelo respondendo à pessoa
      const synthetic = r.message?.model === '<synthetic>' || r.isApiErrorMessage === true;
      const blocks = contentBlocks(r);
      let hasTool = false;
      for (const b of blocks) {
        if (b?.type === 'tool_use' && typeof b.id === 'string') {
          hasTool = true;
          const p = { id: b.id, name: String(b.name ?? ''), ts: e.ts, input: b.input };
          pending.set(b.id, p);
          if (!QUESTION_TOOLS.has(p.name)) lastTool = p;
          const nav = navegadorDaFerramenta(p.name);
          if (nav && e.ts && (!navegador || e.ts >= navegador.em)) navegador = { tipo: nav, em: e.ts };
          const f = EDIT_TOOLS.has(p.name) ? b.input?.file_path ?? b.input?.notebook_path : undefined;
          if (typeof f === 'string' && f) {
            const k = files.indexOf(f);
            if (k >= 0) files.splice(k, 1);
            files.unshift(f);
          }
        } else if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          lastAssistantText = b.text;
          if (!synthetic) stepHasText = true;
        }
      }
      const stop = r.message?.stop_reason;
      if (hasTool) last = 'assistant_tool';
      else if (END_REASONS.has(stop)) {
        last = 'assistant_end';
        // só a vez que terminou falando com a pessoa; trecho em streaming (sem stop_reason) não conta
        if (stepHasText && e.ts) ultimaRespostaEm = Math.max(ultimaRespostaEm ?? 0, e.ts);
      } else if (blocks.length) last = 'assistant_partial';
      continue;
    }

    if (e.type === 'user') {
      if (r.isSidechain) continue;
      const blocks = contentBlocks(r);
      const results = blocks.filter((b) => b?.type === 'tool_result');
      if (results.length) {
        for (const b of results) {
          const id = b.tool_use_id;
          const p = pending.get(id);
          if (!p) continue;
          pending.delete(id);
          const c = e.ts ? comemoracaoDe(p.name, p.input, b) : null;
          if (c === 'erro') tropeco = { em: e.ts };
          else if (c) festa = { tipo: c, em: e.ts };
          // fechou a última aba do grupo do Claude no Chrome: o Chrome dele acabou
          if (navegador?.tipo === 'chrome' && p.name === 'mcp__claude-in-chrome__tabs_close_mcp' && /Group is now empty/i.test(textoDoResultado(b))) {
            navegador = { ...navegador, fechou: true };
          }
          const tur = r.toolUseResult;
          const asyncLaunch = AGENT_TOOLS.has(p.name) && tur && (tur.isAsync === true || tur.status === 'async_launched');
          if (asyncLaunch) background.set(id, { tool: p, agentId: typeof tur.agentId === 'string' ? tur.agentId : undefined });
          else if (SHELL_TOOLS.has(p.name) && p.input?.run_in_background === true) bgShell.set(id, p);
        }
        last = 'tool_result';
        stepHasText = false;
        continue;
      }
      if (r.isMeta) continue;
      const text = humanText(r);
      for (const n of parseTaskNotifications(text)) finishTask(n.toolUseId, n.status);
      if (/^\[Request interrupted by user/.test(text.trim())) {
        pending.clear();
        lastTool = null;
        last = 'interrupted';
        continue;
      }
      if (text.trim()) {
        last = 'user';
        lastAssistantText = '';
        stepHasText = false;
      }
      continue;
    }

    if (e.type === 'queue-operation' && typeof r.content === 'string') {
      for (const n of parseTaskNotifications(r.content)) finishTask(n.toolUseId, n.status);
      continue;
    }
  }

  const lastActivity = Math.max(lastTs, opts.fileMtime ?? 0);
  const age = now - lastActivity;

  // Subagentes ativos: síncronos ainda sem tool_result + em segundo plano sem notificação de fim.
  const subagents: SubagentInfo[] = [];
  const turnAlive = last !== 'interrupted';
  for (const p of pending.values()) {
    if (AGENT_TOOLS.has(p.name) && turnAlive && now - p.ts < longWindow * 3) subagents.push(summarizeAgent(p, false));
  }
  for (const { tool, agentId } of background.values()) {
    if (now - lastActivity < bgStale) subagents.push(summarizeAgent(tool, true, agentId));
  }

  const filesTouched = files.slice(0, 12);
  const activityFor = (state: SessionState): Activity | undefined => {
    if (state === 'TRABALHANDO') {
      const blocking = [...pending.values()].filter((p) => !QUESTION_TOOLS.has(p.name));
      const agent = blocking.find((p) => AGENT_TOOLS.has(p.name));
      const tool = agent ?? blocking[blocking.length - 1] ?? (last === 'tool_result' ? lastTool : null);
      if (tool) return classifyActivity(tool.name, tool.input);
      return { kind: 'pensando', label: 'pensando' };
    }
    const waiting = (bgShell.size > 0 || background.size > 0) && now - lastActivity < bgStale;
    if (waiting) {
      const n = bgShell.size + background.size;
      return { kind: 'esperando', label: n === 1 ? 'esperando 1 tarefa em segundo plano' : `esperando ${n} tarefas em segundo plano` };
    }
    return undefined;
  };
  const result = (state: SessionState, reason: string): DerivedState => ({
    state,
    reason,
    lastActivity,
    subagents,
    filesTouched,
    activity: activityFor(state),
    ...(ultimaRespostaEm ? { ultimaRespostaEm } : {}),
    ...(navegador ? { navegador } : {}),
    ...(festa ? { festa } : {}),
    ...(tropeco ? { tropeco } : {}),
  });

  if (last === 'interrupted') return result('PARADO', 'interrompida pelo usuário');

  const question = [...pending.values()].find((p) => QUESTION_TOOLS.has(p.name));
  if (question) {
    if (now - question.ts < doubtExpires) {
      const qs = questionsOf(question.input);
      if (qs.length) return { ...result('DUVIDA', 'fez uma pergunta e espera resposta no app'), openQuestions: qs };
      return result('DUVIDA', question.name === 'ExitPlanMode' ? 'plano esperando sua aprovação' : 'fez uma pergunta e espera resposta');
    }
    return result('PARADO', 'pergunta antiga sem resposta');
  }

  if (last === 'assistant_end') {
    if (endsWithQuestion(lastAssistantText) && age < doubtExpires) return result('DUVIDA', 'terminou a vez com uma pergunta');
    return result('PARADO', 'terminou a vez');
  }

  if (last === 'none') return result('PARADO', 'sem conversa recente');

  const blocking = [...pending.values()].filter((p) => !QUESTION_TOOLS.has(p.name));
  if (blocking.length) {
    const oldest = blocking.reduce((a, b) => (a.ts <= b.ts ? a : b));
    const isLong = blocking.some((p) => LONG_TOOLS.has(p.name));
    if (isLong) {
      if (age < longWindow) return result('TRABALHANDO', `rodando ${oldest.name}`);
      return result('PARADO', `${oldest.name} sem notícia há muito tempo`);
    }
    if (age < permissionAfter) return result('TRABALHANDO', `usando ${oldest.name}`);
    if (age < doubtExpires) return result('DUVIDA', `parada em ${oldest.name}: talvez esperando permissão`);
    return result('PARADO', 'ferramenta antiga sem resposta');
  }

  if (age < modelWindow) return result('TRABALHANDO', 'pensando');
  return result('PARADO', 'sem atividade recente');
}

// ---------------------------------------------------------------------------
// Mensagens para a gaveta

const MAX_TEXT = 6000;
const MAX_RESULT = 600;

function clip(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + '\n…' : s;
}

function stripReminders(s: string): string {
  return s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
}

function toolSummary(name: string, input: Json): string {
  if (!input || typeof input !== 'object') return '';
  const pick =
    input.description ?? input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.skill ?? input.prompt ?? '';
  if (name === 'AskUserQuestion' && Array.isArray(input.questions)) {
    return input.questions.map((q: Json) => q?.question).filter(Boolean).join(' / ');
  }
  return snippet(typeof pick === 'string' ? pick : JSON.stringify(pick), 140);
}

function resultText(b: Json): string {
  const c = b?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((x: Json) => (x?.type === 'text' ? x.text : x?.type === 'image' ? '[imagem]' : '')).join('\n');
  return '';
}

const ENVELOPE_INICIO = /^The sala-ponte plugin sent a message:\s*\n/;
const ENVELOPE_FIM = /\n+This is how Claude Code surfaces a prompt a plugin submits between turns[\s\S]*$/;
const ANEXOS_DA_SALA = /\n*Anexos enviados pela Sala \(abra com a ferramenta Read\):\n((?:- [^\n]+\n?)+)/;

/**
 * A mensagem que a pessoa mandou pela sala chega embrulhada pelo Claude Code ("The sala-ponte plugin
 * sent a message: … This is how Claude Code surfaces …"). Devolve só o que a pessoa escreveu, com os
 * anexos pelo nome do arquivo; texto sem o envelope volta null.
 */
export function semEnvelopeDaSala(text: string): string | null {
  if (!ENVELOPE_INICIO.test(text)) return null;
  let t = text.replace(ENVELOPE_INICIO, '').replace(ENVELOPE_FIM, '');
  t = t.replace(ANEXOS_DA_SALA, (_m, linhas: string) => {
    const nomes = linhas
      .split('\n')
      .map((l) => l.replace(/^- /, '').trim())
      .filter(Boolean)
      .map((caminho) => (caminho.split(/[\\/]/).pop() ?? caminho).replace(/^[0-9a-f-]{36}-/i, ''));
    return nomes.length ? `\n\n📎 ${nomes.join(' · ')}` : '';
  });
  return t.trim();
}

export function extractMessages(entries: Entry[], limit = 50): ChatMessage[] {
  const msgs: ChatMessage[] = [];
  const byTool = new Map<string, ChatMessage>();
  for (const e of entries) {
    const r = e.raw;
    if (e.type === 'assistant') {
      for (const b of contentBlocks(r)) {
        if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          msgs.push({ id: `${r.uuid ?? msgs.length}-t`, role: 'assistant', ts: e.ts, text: clip(b.text, MAX_TEXT) });
        } else if (b?.type === 'tool_use') {
          const m: ChatMessage = {
            id: String(b.id ?? r.uuid),
            role: 'tool',
            ts: e.ts,
            tool: { name: String(b.name ?? '?'), summary: toolSummary(String(b.name), b.input), pending: true },
          };
          msgs.push(m);
          if (b.id) byTool.set(b.id, m);
        }
      }
    } else if (e.type === 'user') {
      const blocks = contentBlocks(r);
      const results = blocks.filter((b) => b?.type === 'tool_result');
      if (results.length) {
        for (const b of results) {
          const m = byTool.get(b.tool_use_id);
          if (m?.tool) {
            m.tool.pending = false;
            m.tool.isError = b.is_error === true;
            m.tool.result = clip(resultText(b).trim(), MAX_RESULT);
          }
        }
        continue;
      }
      if (r.isMeta) continue;
      const text = humanText(r);
      const notes = parseTaskNotifications(text);
      if (notes.length) {
        const summary = text.match(/<summary>([\s\S]*?)<\/summary>/)?.[1]?.trim();
        msgs.push({ id: String(r.uuid ?? msgs.length), role: 'notice', ts: e.ts, text: summary ? snippet(summary, 200) : 'tarefa em segundo plano terminou' });
        continue;
      }
      const clean = stripReminders(text);
      if (!clean) continue;
      if (/^\[Request interrupted by user/.test(clean)) {
        msgs.push({ id: String(r.uuid ?? msgs.length), role: 'notice', ts: e.ts, text: 'interrompida pelo usuário' });
        continue;
      }
      if (clean.startsWith('<command-') || clean.startsWith('<local-command')) continue;
      const daSala = semEnvelopeDaSala(clean);
      if (daSala !== null) {
        if (daSala) msgs.push({ id: String(r.uuid ?? msgs.length), role: 'user', ts: e.ts, text: clip(daSala, MAX_TEXT), viaSala: true });
        continue;
      }
      msgs.push({ id: String(r.uuid ?? msgs.length), role: 'user', ts: e.ts, text: clip(clean, MAX_TEXT) });
    }
  }
  return msgs.slice(-limit);
}
