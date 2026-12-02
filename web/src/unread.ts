// Pontinho azul de "não lida": o Claude terminou a vez com uma resposta e a pessoa ainda não abriu
// o crachá dele. Lógica pura aqui; o armazenamento é o localStorage do navegador (try/catch: pode
// faltar numa janela anônima e a sala segue funcionando, só sem lembrar entre recargas).

import type { SessionInfo } from '../../shared/types.ts';

/** sessionId -> ultimaRespostaEm já vista (ms) */
export type Seen = Record<string, number>;

export const SEEN_KEY = 'sala.vistoEm';
const MAX_ENTRIES = 300;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** null = nunca guardou nada (primeira visita): tudo o que estiver na sala conta como já visto. */
export function loadSeen(store: Store | null = defaultStore()): Seen | null {
  try {
    const raw = store?.getItem(SEEN_KEY);
    if (raw == null) return null;
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const out: Seen = {};
    for (const [k, v] of Object.entries(o)) if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    return out;
  } catch {
    return null;
  }
}

export function saveSeen(seen: Seen, store: Store | null = defaultStore()): void {
  try {
    store?.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* sem armazenamento: vale só nesta aba */
  }
}

type Resp = Pick<SessionInfo, 'id' | 'ultimaRespostaEm'>;

/**
 * Quem a sala ainda não conhece entra como visto até a resposta que já tem: na primeira visita
 * (seen === null) isso vale para todos, sem uma enxurrada de pontinhos; depois, para quem chega
 * na sala (ponte ligada numa conversa antiga). Só respostas novas daí em diante acendem o ponto.
 * Devolve o mesmo objeto quando nada muda.
 */
export function seedSeen(seen: Seen | null, sessions: readonly Resp[]): Seen {
  const base = seen ?? {};
  let out = base;
  for (const s of sessions) {
    if (s.id in out) continue;
    if (out === base) out = { ...base };
    out[s.id] = s.ultimaRespostaEm ?? 0;
  }
  return out;
}

/** Tem resposta nova que a pessoa não viu. Trabalhando de novo não mostra (o ponto volta ao fim da vez). */
export function isUnread(s: Pick<SessionInfo, 'id' | 'ultimaRespostaEm' | 'state'>, seen: Seen): boolean {
  if (!s.ultimaRespostaEm || s.state === 'TRABALHANDO') return false;
  const v = seen[s.id];
  return v !== undefined && s.ultimaRespostaEm > v;
}

/** Abriu o crachá: viu até a resposta atual. Devolve o mesmo objeto quando nada muda. */
export function markSeen(seen: Seen, s: Resp): Seen {
  const at = s.ultimaRespostaEm ?? 0;
  if ((seen[s.id] ?? -1) >= at) return seen;
  return { ...seen, [s.id]: at };
}

/** Não deixa o mapa crescer sem fim: com folga, fica só quem ainda existe. */
export function pruneSeen(seen: Seen, alive: ReadonlySet<string>): Seen {
  const keys = Object.keys(seen);
  if (keys.length <= MAX_ENTRIES) return seen;
  const out: Seen = {};
  for (const k of keys) if (alive.has(k)) out[k] = seen[k];
  return out;
}

/** O número da aba: quem pede atenção, por resposta não lida ou dúvida (sem contar duas vezes). */
export function attentionCount(sessions: readonly Pick<SessionInfo, 'id' | 'ultimaRespostaEm' | 'state'>[], seen: Seen): number {
  return sessions.filter((s) => s.state === 'DUVIDA' || isUnread(s, seen)).length;
}

export function pageTitle(n: number): string {
  return n > 0 ? `(${n}) Sala dos Claudinhos` : 'Sala dos Claudinhos';
}

/** Ids que ficaram não lidos agora (para o plim), comparando com a avaliação anterior. */
export function newlyUnread(before: ReadonlySet<string>, now: ReadonlySet<string>): string[] {
  return [...now].filter((id) => !before.has(id));
}
