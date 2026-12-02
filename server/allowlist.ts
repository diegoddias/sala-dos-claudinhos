// Lista das sessões com ponte: %USERPROFILE%\.sala-dos-claudinhos\ponte-sessoes.json
// Formato: { "sessoes": [ { "id": "<uuid>", "nome": "<rótulo opcional>" } ] }
//
// A conta do Claude é dividida com outras pessoas, então a ponte é opt-in por sessão:
// o mod só liga nas sessões listadas, e o servidor só aceita (e só mostra) essas.
// Arquivo ausente ou fora do formato = lista vazia (ninguém tem ponte).

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TOKEN_DIR } from './token.ts';
import { MAX_NOME, UUID } from '../shared/ponte-lista.ts';

export { MAX_NOME };
export const ALLOWLIST_FILE = join(TOKEN_DIR, 'ponte-sessoes.json');

export interface AllowEntry {
  id: string;
  nome?: string;
}

/** Aceita só o formato esperado. Qualquer item fora do formato invalida o arquivo inteiro (null). */
export function parseAllowlist(text: string): AllowEntry[] | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const list = (v as Record<string, unknown>).sessoes;
  if (!Array.isArray(list)) return null;
  const out: AllowEntry[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || !UUID.test(o.id)) return null;
    if (o.nome !== undefined && typeof o.nome !== 'string') return null;
    const id = o.id.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const nome = typeof o.nome === 'string' ? o.nome.trim().slice(0, MAX_NOME) : '';
    out.push(nome ? { id, nome } : { id });
  }
  return out;
}

/** null = arquivo ausente, ilegível ou fora do formato. */
export function readAllowlist(file = ALLOWLIST_FILE): AllowEntry[] | null {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  return parseAllowlist(text);
}

/** Grava de forma atômica (arquivo temporário + rename), criando a pasta se preciso. */
export function writeAllowlist(entries: AllowEntry[], file = ALLOWLIST_FILE): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  const body = { sessoes: entries.map((e) => (e.nome ? { id: e.id, nome: e.nome } : { id: e.id })) };
  writeFileSync(tmp, JSON.stringify(body, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, file);
}

/** Leitura com cache curto: o servidor consulta a lista a cada requisição do mod. */
export class Allowlist {
  private cache: { at: number; map: Map<string, string | undefined> } | null = null;
  private file: string;
  private ttlMs: number;
  private now: () => number;
  constructor(file = ALLOWLIST_FILE, ttlMs = 2000, now: () => number = Date.now) {
    this.file = file;
    this.ttlMs = ttlMs;
    this.now = now;
  }

  /** id (minúsculo) → nome opcional */
  get(): Map<string, string | undefined> {
    const t = this.now();
    if (!this.cache || t - this.cache.at >= this.ttlMs) {
      const list = readAllowlist(this.file) ?? [];
      this.cache = { at: t, map: new Map(list.map((e) => [e.id, e.nome])) };
    }
    return this.cache.map;
  }

  has(id: string): boolean {
    return this.get().has(id.toLowerCase());
  }

  /** Esquece o cache: a próxima leitura vai ao arquivo (depois que a própria sala escreveu nele). */
  recarregar(): void {
    this.cache = null;
  }
}
