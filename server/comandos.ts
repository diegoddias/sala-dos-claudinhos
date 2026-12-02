// Comandos e skills para o seletor do crachá.
//
// A fonte principal é o próprio mod: ele manda o `$.command.list()` da sessão (skills e comandos
// de plugins ligados nela, do usuário e de MCP), que é exatamente o que a sessão consegue rodar.
// Enquanto o mod não mandou, a sala mostra as skills do usuário lidas do disco
// (%USERPROFILE%\.claude\skills\<nome>\SKILL.md), só leitura.

import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Comando {
  name: string;
  description: string;
  /** de onde veio, como o Claude Code diz: plugin, user, mcp; `disco` = lido do disco pela sala */
  source: string;
}

export const MAX_COMANDOS = 300;
const MAX_DESC = 200;
const NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,99}$/;
const SOURCES = new Set(['plugin', 'user', 'mcp']);

export const USER_SKILLS_DIR = join(homedir(), '.claude', 'skills');

/** A lista que o mod mandou. Fora do formato: null. */
export function parseComandos(v: unknown): Comando[] | null {
  if (!Array.isArray(v) || v.length > MAX_COMANDOS) return null;
  const out: Comando[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const c = raw as Record<string, unknown>;
    if (typeof c.name !== 'string' || !NAME.test(c.name)) return null;
    if (typeof c.description !== 'string' || typeof c.source !== 'string' || !SOURCES.has(c.source)) return null;
    if (seen.has(c.name)) continue;
    seen.add(c.name);
    out.push({ name: c.name, description: c.description.slice(0, MAX_DESC), source: c.source });
  }
  return out;
}

/** `name` e `description` do cabeçalho YAML de um SKILL.md (o básico: valor numa linha ou em bloco). */
export function parseFrontmatter(text: string): { name?: string; description?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const lines = m[1]!.split(/\r?\n/);
  const out: Record<string, string> = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = /^(name|description):\s*(.*)$/.exec(lines[i]!);
    if (!kv) continue;
    let value = kv[2]!.trim();
    if (value === '|' || value === '>' || value === '|-' || value === '>-' || value === '') {
      const block: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!)) block.push(lines[++i]!.trim());
      value = block.join(' ');
    }
    out[kv[1]!] = value.replace(/^(["'])([\s\S]*)\1$/, '$2');
  }
  return out;
}

/** Skills do usuário no disco. Nunca lança: pasta ausente = lista vazia. */
export function readUserSkills(dir = USER_SKILLS_DIR): Comando[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const out: Comando[] = [];
  for (const e of entries.sort()) {
    let text: string;
    try {
      text = readFileSync(join(dir, e, 'SKILL.md'), 'utf8').slice(0, 16 * 1024);
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text);
    const name = fm.name && NAME.test(fm.name) ? fm.name : NAME.test(e) ? e : null;
    if (!name) continue;
    out.push({ name, description: (fm.description ?? '').slice(0, MAX_DESC), source: 'disco' });
    if (out.length >= MAX_COMANDOS) break;
  }
  return out;
}
