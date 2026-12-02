// Claude do dia, conquistas e comemorações: as contas, sem desenho nem DOM (testadas em test/dia.test.ts).
//
// Os números de hoje vêm do servidor (GET /api/dia); "bravo" é só da sala: contado aqui e guardado por
// dia no navegador. O critério do Claude do dia troca a cada dia pela data local, sempre o mesmo no dia.

import type { DiaNumeros, SessionInfo, TipoFesta } from '../../shared/types.ts';

/** Os números de um claudinho hoje: os do servidor e as vezes que ficou bravo na sala. */
export interface Numeros extends DiaNumeros {
  bravo: number;
}

export const numerosZerados = (): Numeros => ({
  ferramentas: 0, arquivos: 0, agentes: 0, ativoMs: 0, maiorSequenciaMs: 0, madrugador: false, coruja: false, bravo: 0,
});

export type CriterioId = 'lida' | 'arquivos' | 'ferramentas' | 'agentes' | 'bravo';

export interface Criterio {
  id: CriterioId;
  /** no painel: "Mais tempo na lida" */
  titulo: string;
  /** no quadro (cabe em 11 letras da fonte pequena) */
  rotulo: string;
  valor(n: Numeros): number;
}

export const CRITERIOS: readonly Criterio[] = [
  { id: 'lida', titulo: 'Mais tempo na lida', rotulo: 'NA LIDA', valor: (n) => n.ativoMs },
  { id: 'arquivos', titulo: 'Mais arquivos mexidos', rotulo: 'ARQUIVOS', valor: (n) => n.arquivos },
  { id: 'ferramentas', titulo: 'Mais ferramentas usadas', rotulo: 'FERRAMENTAS', valor: (n) => n.ferramentas },
  { id: 'agentes', titulo: 'Mais agentes secretos chamados', rotulo: 'AGENTES', valor: (n) => n.agentes },
  { id: 'bravo', titulo: 'Mais vezes bravo', rotulo: 'VEZES BRAVO', valor: (n) => n.bravo },
];

/** AAAA-MM-DD na data local do navegador. */
export function diaLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** O critério do dia: um por dia, em rodízio, pela data local (o mesmo o dia todo, em qualquer recarga). */
export function criterioDoDia(d: Date): Criterio {
  const n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  return CRITERIOS[((n % CRITERIOS.length) + CRITERIOS.length) % CRITERIOS.length];
}

/** Tempo curto: "45 min", "2 h 05". */
export function tempoCurto(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

/** O número do critério por extenso, para o painel. */
export function valorPorExtenso(c: Criterio, n: Numeros): string {
  const v = c.valor(n);
  switch (c.id) {
    case 'lida': return tempoCurto(v);
    case 'arquivos': return v === 1 ? '1 arquivo' : `${v} arquivos`;
    case 'ferramentas': return v === 1 ? '1 ferramenta' : `${v} ferramentas`;
    case 'agentes': return v === 1 ? '1 agente' : `${v} agentes`;
    case 'bravo': return v === 1 ? '1 vez' : `${v} vezes`;
  }
}

/** O número do critério no quadro: "2H05", "45MIN", "137". */
export function valorNoQuadro(c: Criterio, n: Numeros): string {
  const v = c.valor(n);
  if (c.id !== 'lida') return String(v);
  const min = Math.floor(v / 60_000);
  return min < 60 ? `${min}MIN` : `${Math.floor(min / 60)}H${String(min % 60).padStart(2, '0')}`;
}

export interface Concorrente {
  id: string;
  nome: string;
  costume: string;
  n: Numeros;
}

/** Do maior para o menor no critério; empate: quem chegou primeiro hoje (depois, o nome). */
export function ranking(lista: readonly Concorrente[], c: Criterio): Concorrente[] {
  return [...lista].sort(
    (a, b) =>
      c.valor(b.n) - c.valor(a.n) ||
      (a.n.primeiroEm ?? Infinity) - (b.n.primeiroEm ?? Infinity) ||
      a.nome.localeCompare(b.nome, 'pt-BR') ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** O Claude do dia, ou null quando ninguém tem número acima de zero no critério. */
export function claudeDoDia(lista: readonly Concorrente[], c: Criterio): Concorrente | null {
  const r = ranking(lista, c)[0];
  return r && c.valor(r.n) > 0 ? r : null;
}

// ---------------------------------------------------------------------------
// Conquistas (ganhas no dia; zeram à meia-noite)

export type ConquistaId = 'maratonista' | 'cem' | 'madrugador' | 'coruja' | 'espionagem' | 'escritor' | 'pavio';

export interface Conquista {
  id: ConquistaId;
  nome: string;
  descricao: string;
}

const H2 = 2 * 3600_000;

const REGRAS: ReadonlyArray<Conquista & { ganhou: (n: Numeros) => boolean }> = [
  { id: 'maratonista', nome: 'Maratonista', descricao: '2 h seguidas na lida', ganhou: (n) => n.maiorSequenciaMs >= H2 },
  { id: 'cem', nome: 'Cem ferramentas', descricao: '100 ferramentas no dia', ganhou: (n) => n.ferramentas >= 100 },
  { id: 'madrugador', nome: 'Madrugador', descricao: 'trabalhou antes das 7h', ganhou: (n) => n.madrugador },
  { id: 'coruja', nome: 'Coruja', descricao: 'trabalhou depois das 22h', ganhou: (n) => n.coruja },
  { id: 'espionagem', nome: 'Chefe de espionagem', descricao: '5 agentes secretos no dia', ganhou: (n) => n.agentes >= 5 },
  { id: 'escritor', nome: 'Escritor', descricao: '20 arquivos mexidos no dia', ganhou: (n) => n.arquivos >= 20 },
  { id: 'pavio', nome: 'Pavio curto', descricao: 'ficou bravo 3 vezes no dia', ganhou: (n) => n.bravo >= 3 },
];

export const CONQUISTAS: readonly Conquista[] = REGRAS.map(({ id, nome, descricao }) => ({ id, nome, descricao }));

/** As conquistas de hoje, na ordem da lista. */
export function conquistasDe(n: Numeros): Conquista[] {
  return REGRAS.filter((r) => r.ganhou(n)).map(({ id, nome, descricao }) => ({ id, nome, descricao }));
}

export interface ConquistaNova {
  sessionId: string;
  nome: string;
  conquista: Conquista;
}

/** Chave de uma conquista já avisada: "sessão:conquista". */
export const chaveAvisada = (sessionId: string, c: ConquistaId) => `${sessionId}:${c}`;

/** O que foi ganho e ainda não foi avisado hoje. */
export function conquistasNovas(lista: readonly Concorrente[], avisadas: ReadonlySet<string>): ConquistaNova[] {
  const out: ConquistaNova[] = [];
  for (const c of lista) for (const q of conquistasDe(c.n)) if (!avisadas.has(chaveAvisada(c.id, q.id))) out.push({ sessionId: c.id, nome: c.nome, conquista: q });
  return out;
}

// ---------------------------------------------------------------------------
// Guardado no navegador, por dia (bravos e conquistas avisadas). Tudo em try/catch: sem armazenamento, a
// sala funciona igual, só esquece no recarregar.

export interface Armazem {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function armazemPadrao(): Armazem | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const CHAVE_BRAVOS = 'sala-bravos-do-dia';
const CHAVE_AVISADAS = 'sala-conquistas-avisadas';

function ler<T>(k: string, dia: string, a: Armazem | null): T | null {
  try {
    const v = JSON.parse(a?.getItem(k) ?? 'null');
    return v && typeof v === 'object' && v.dia === dia ? (v.dados as T) : null;
  } catch {
    return null;
  }
}

function gravar(k: string, dia: string, dados: unknown, a: Armazem | null): void {
  try {
    a?.setItem(k, JSON.stringify({ dia, dados }));
  } catch {
    /* sem armazenamento: só esquece no recarregar */
  }
}

/** Quantas vezes cada um ficou bravo hoje (de outro dia: zera). */
export function carregarBravos(dia: string, a: Armazem | null = armazemPadrao()): Record<string, number> {
  const v = ler<Record<string, unknown>>(CHAVE_BRAVOS, dia, a);
  const out: Record<string, number> = {};
  if (v) for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
  return out;
}

/** Mais uma vez bravo hoje; devolve o novo total. */
export function somarBravo(id: string, dia: string, a: Armazem | null = armazemPadrao()): number {
  const b = carregarBravos(dia, a);
  b[id] = (b[id] ?? 0) + 1;
  gravar(CHAVE_BRAVOS, dia, b, a);
  return b[id];
}

export function carregarAvisadas(dia: string, a: Armazem | null = armazemPadrao()): Set<string> {
  const v = ler<unknown>(CHAVE_AVISADAS, dia, a);
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
}

export function salvarAvisadas(dia: string, s: ReadonlySet<string>, a: Armazem | null = armazemPadrao()): void {
  gravar(CHAVE_AVISADAS, dia, [...s], a);
}

// ---------------------------------------------------------------------------
// Comemorações: só o que aconteceu depois que a página abriu

export interface Efeito {
  id: string;
  tipo: TipoFesta | 'erro';
  em: number;
}

/** O último commit/push/teste e o último erro vistos de cada sessão. */
export type Vistos = Map<string, { festa: number; tropeco: number }>;

/**
 * Os eventos novos desde a última olhada. A primeira vez que uma sessão aparece só anota (não reanima o
 * que já estava no transcript), e nada anterior a `desde` (a abertura da página) é animado.
 */
export function eventosNovos(vistos: Vistos, sessions: readonly Pick<SessionInfo, 'id' | 'festa' | 'tropeco'>[], desde: number): Efeito[] {
  const out: Efeito[] = [];
  for (const s of sessions) {
    const f = s.festa?.em ?? 0;
    const t = s.tropeco?.em ?? 0;
    const v = vistos.get(s.id);
    vistos.set(s.id, { festa: Math.max(f, v?.festa ?? 0), tropeco: Math.max(t, v?.tropeco ?? 0) });
    if (!v) continue;
    if (s.festa && f > v.festa && f > desde) out.push({ id: s.id, tipo: s.festa.tipo, em: f });
    if (s.tropeco && t > v.tropeco && t > desde) out.push({ id: s.id, tipo: 'erro', em: t });
  }
  return out;
}

