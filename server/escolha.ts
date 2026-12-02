// Modelo, esforço e agente escolhidos na sala para uma resposta, e a lista de agentes da sessão.
//
// O mod aplica o modelo e o esforço no hook `turn.step` (a API de mods deixa trocar `model` e
// `effort` de cada pedido ao modelo): só na vez que a resposta abrir, ou em todas, se "fixar". O
// agente vira um pedido no fim do texto para o Claude delegar a resposta àquele subagente com a
// ferramenta Agent e trazer o resultado.

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseFrontmatter } from './comandos.ts';

/** `padrao` com `fixar`: solta o modelo fixado e volta ao da sessão. */
export const MODELOS = ['padrao', 'opus', 'sonnet', 'haiku', 'fable'] as const;
export const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Modelo = (typeof MODELOS)[number];
export type Esforco = (typeof ESFORCOS)[number];

export interface Escolha {
  modelo?: Modelo;
  esforco?: Esforco;
  /** vale para a conversa toda até soltar, em vez de só para a vez desta resposta */
  fixar?: true;
  /** subagente que cuida da resposta */
  agente?: string;
}

export interface Agente {
  name: string;
  description: string;
  /** de onde veio: built-in, plugin, userSettings... (o que o motor diz); `disco` = lido de ~/.claude/agents */
  source: string;
}

/** O modelo da sessão segundo o mod, e o que a sala fixou. */
export interface ModeloDaSessao {
  /** o modelo da sessão como o /model mostra */
  atual?: string;
  fixo?: Modelo;
  esforcoFixo?: Esforco;
}

const AGENT_NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,99}$/;
const MODEL_TEXT = /^[A-Za-z0-9._:@\[\]-]{1,100}$/;
export const MAX_AGENTES = 200;
const MAX_DESC = 300;

/**
 * A escolha que a sala mandou junto com a resposta. Ausente ou vazia: undefined (nada muda).
 * Fora do formato: null (a resposta é recusada).
 */
export function parseEscolha(v: unknown): Escolha | undefined | null {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!['modelo', 'esforco', 'fixar', 'agente'].includes(k)) return null;
  const out: Escolha = {};
  if (o.modelo !== undefined) {
    if (!MODELOS.includes(o.modelo as Modelo)) return null;
    out.modelo = o.modelo as Modelo;
  }
  if (o.esforco !== undefined) {
    if (!ESFORCOS.includes(o.esforco as Esforco)) return null;
    out.esforco = o.esforco as Esforco;
  }
  if (o.fixar !== undefined) {
    if (typeof o.fixar !== 'boolean') return null;
    if (o.fixar) out.fixar = true;
  }
  if (o.agente !== undefined) {
    if (typeof o.agente !== 'string' || !AGENT_NAME.test(o.agente)) return null;
    out.agente = o.agente;
  }
  // "padrão" só faz sentido para soltar o fixado; numa resposta só, é não escolher nada
  if (out.modelo === 'padrao' && !out.fixar) delete out.modelo;
  return Object.keys(out).length ? out : undefined;
}

/** O que o mod diz ao consultar (`atual`, `fixo`, `esforcoFixo` na query). Nada aproveitável: undefined. */
export function parseModeloDaSessao(atual: string | null, fixo: string | null, esforcoFixo: string | null): ModeloDaSessao | undefined {
  const out: ModeloDaSessao = {};
  if (atual && MODEL_TEXT.test(atual)) out.atual = atual;
  if (fixo && MODELOS.includes(fixo as Modelo) && fixo !== 'padrao') out.fixo = fixo as Modelo;
  if (esforcoFixo && ESFORCOS.includes(esforcoFixo as Esforco)) out.esforcoFixo = esforcoFixo as Esforco;
  return atual !== null || fixo !== null ? out : undefined;
}

/** A lista que o mod mandou. Fora do formato: null. */
export function parseAgentes(v: unknown): Agente[] | null {
  if (!Array.isArray(v) || v.length > MAX_AGENTES) return null;
  const out: Agente[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const a = raw as Record<string, unknown>;
    if (typeof a.name !== 'string' || !AGENT_NAME.test(a.name)) return null;
    if (typeof a.description !== 'string' || typeof a.source !== 'string' || a.source.length > 40) return null;
    if (seen.has(a.name)) continue;
    seen.add(a.name);
    out.push({ name: a.name, description: a.description.slice(0, MAX_DESC), source: a.source.replace(/[^A-Za-z0-9_-]/g, '') || 'outro' });
  }
  return out;
}

export const USER_AGENTS_DIR = join(homedir(), '.claude', 'agents');

/** Os agentes do usuário no disco (~/.claude/agents/*.md). Nunca lança: pasta ausente = lista vazia. */
export function readUserAgents(dir = USER_AGENTS_DIR): Agente[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const out: Agente[] = [];
  for (const f of entries.sort()) {
    if (!f.toLowerCase().endsWith('.md')) continue;
    let text: string;
    try {
      text = readFileSync(join(dir, f), 'utf8').slice(0, 16 * 1024);
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text);
    const stem = f.slice(0, -3);
    const name = fm.name && AGENT_NAME.test(fm.name) ? fm.name : AGENT_NAME.test(stem) ? stem : null;
    if (!name || out.some((a) => a.name === name)) continue;
    out.push({ name, description: (fm.description ?? '').slice(0, MAX_DESC), source: 'disco' });
    if (out.length >= MAX_AGENTES) break;
  }
  return out;
}
