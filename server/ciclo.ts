// O que aconteceu com cada anexo depois de entregue, lido do transcript (funções puras, sem disco):
//
// - enviado: subiu para o servidor; a resposta ainda não chegou ao Claude;
// - entregue: a resposta com ele chegou ao Claude, e a vez ainda não acabou;
// - lido: uma chamada de ferramenta (Read, Bash, PowerShell, Skill, Grep...) citou o arquivo,
//   pelo nome que o servidor deu a ele (<uuid>-<nome>, único). Guarda a hora e a ferramenta;
// - nao-lido: a vez que recebeu a resposta acabou sem nenhuma ferramenta citar o arquivo
//   (se ele for lido numa vez seguinte, passa a "lido").
//
// Também junta os arquivos que o Claude escreveu (Write, Edit, NotebookEdit) na vez em que leu o
// anexo, ou na vez da entrega, para a sala mostrar como "produzidos".

import type { Entry } from './transcript.ts';

export type EstadoAnexo = 'enviado' | 'entregue' | 'lido' | 'nao-lido';

export interface CicloAnexo {
  estado: EstadoAnexo;
  /** quando a primeira ferramenta citou o arquivo (ms) */
  lidoEm?: number;
  /** a ferramenta que citou (Skill vem com o nome da skill: "Skill pdf") */
  ferramenta?: string;
  /** arquivos escritos pelo Claude naquela vez (caminhos como vieram), até 6 */
  produzidos: string[];
}

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const END_REASONS = new Set(['end_turn', 'stop_sequence', 'max_tokens', 'refusal']);
/** folga entre o relógio do servidor (entregue em) e o do transcript */
const SLACK_MS = 5_000;
const MAX_PRODUZIDOS = 6;

interface ToolUse {
  name: string;
  ts: number;
  /** os textos do input, com barras normalizadas e em minúsculas */
  texts: string[];
  input: unknown;
}

const norm = (s: string) => s.replace(/\\+/g, '/').toLowerCase();

function strings(v: unknown, out: string[], depth = 0): void {
  if (depth > 6 || out.length > 200) return;
  if (typeof v === 'string') out.push(norm(v));
  else if (Array.isArray(v)) for (const x of v) strings(x, out, depth + 1);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out, depth + 1);
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

/** As chamadas de ferramenta e os fins de vez da conversa principal, a partir de `desde`. */
function scan(entries: readonly Entry[], desde: number): { tools: ToolUse[]; ends: number[] } {
  const tools: ToolUse[] = [];
  const ends: number[] = [];
  for (const e of entries) {
    if (e.type !== 'assistant' || !e.ts || e.ts < desde) continue;
    const r = e.raw;
    if (r?.isSidechain) continue;
    const blocks = Array.isArray(r?.message?.content) ? r.message.content : [];
    let hasTool = false;
    for (const b of blocks) {
      if (b?.type !== 'tool_use') continue;
      hasTool = true;
      const texts: string[] = [];
      strings(b.input, texts);
      const name = String(b.name ?? '');
      tools.push({ name, ts: e.ts, texts, input: b.input });
    }
    if (!hasTool && END_REASONS.has(r?.message?.stop_reason)) ends.push(e.ts);
  }
  return { tools, ends };
}

function toolLabel(t: ToolUse): string {
  const input = t.input as Record<string, unknown> | null;
  if (t.name === 'Skill' && input && typeof input.skill === 'string') return `Skill ${input.skill}`.slice(0, 80);
  return t.name.slice(0, 80);
}

/**
 * O ciclo de cada anexo de uma resposta. `entregueEm` ausente: a resposta ainda não chegou ao
 * Claude (todos "enviado").
 */
export function cicloDosAnexos(entries: readonly Entry[], anexos: ReadonlyArray<{ caminho: string }>, entregueEm?: number): CicloAnexo[] {
  if (entregueEm === undefined) return anexos.map(() => ({ estado: 'enviado' as const, produzidos: [] }));
  const desde = entregueEm - SLACK_MS;
  const { tools, ends } = scan(entries, desde);
  const proprios = new Set(anexos.map((a) => norm(a.caminho)));
  const fimDepois = (t: number) => ends.find((x) => x >= t);

  return anexos.map((a) => {
    const chave = norm(baseName(a.caminho));
    const leitura = chave ? tools.find((t) => t.texts.some((s) => s.includes(chave))) : undefined;
    const inicio = leitura?.ts ?? entregueEm;
    const fim = fimDepois(inicio);
    const produzidos: string[] = [];
    for (const t of tools) {
      if (!WRITE_TOOLS.has(t.name) || t.ts < inicio - SLACK_MS || (fim !== undefined && t.ts > fim)) continue;
      const input = t.input as Record<string, unknown> | null;
      const f = input?.file_path ?? input?.notebook_path;
      if (typeof f !== 'string' || !f || proprios.has(norm(f)) || produzidos.includes(f)) continue;
      produzidos.push(f.slice(0, 500));
      if (produzidos.length >= MAX_PRODUZIDOS) break;
    }
    if (leitura) return { estado: 'lido' as const, lidoEm: leitura.ts, ferramenta: toolLabel(leitura), produzidos };
    if (fimDepois(entregueEm) !== undefined) return { estado: 'nao-lido' as const, produzidos };
    return { estado: 'entregue' as const, produzidos };
  });
}

/** O modelo da última resposta do Claude no trecho lido (message.model), sem as sintéticas do app. */
export function ultimoModelo(entries: readonly Entry[]): string | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e.type !== 'assistant' || e.raw?.isSidechain) continue;
    const m = e.raw?.message?.model;
    if (typeof m === 'string' && m && m !== '<synthetic>' && /^[A-Za-z0-9._:@\[\]-]{1,100}$/.test(m)) return m;
  }
  return undefined;
}
