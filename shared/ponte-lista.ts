// Regras da lista da ponte que valem no servidor e na sala: o tamanho do nome, o formato do id,
// e o que a sala recebe de cada conversa que ainda não está nela (sem conteúdo da conversa).

export const MAX_NOME = 40;
/** título encurtado na lista do "Chamar" */
export const MAX_TITULO_CANDIDATA = 80;
/** o filtro de período do "Chamar" (ms; null = todo o período). O primeiro é o padrão. */
export const PERIODOS_CANDIDATAS: ReadonlyArray<{ id: string; rotulo: string; ms: number | null }> = [
  { id: '24h', rotulo: '24 horas', ms: 24 * 3600_000 },
  { id: '3d', rotulo: '3 dias', ms: 3 * 24 * 3600_000 },
  { id: '7d', rotulo: '7 dias', ms: 7 * 24 * 3600_000 },
  { id: '15d', rotulo: '15 dias', ms: 15 * 24 * 3600_000 },
  { id: '30d', rotulo: '30 dias', ms: 30 * 24 * 3600_000 },
  { id: 'todo', rotulo: 'Todo o período', ms: null },
];

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Uma conversa local que ainda não está na sala: só o que basta para reconhecer qual é. */
export interface CandidataSala {
  id: string;
  titulo: string;
  cwd?: string;
  lastActivity: number;
}

// caracteres de controle (C0, DEL, C1), separadores de linha e marcas de direção do texto
export const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/**
 * Nome curto opcional dado ao chamar. Vazio ou só espaços = sem nome.
 * Recusa (em vez de cortar) o que passar do tamanho ou tiver caractere de controle.
 */
export function validarNome(v: unknown): { ok: true; nome?: string } | { ok: false; erro: string } {
  if (v === undefined || v === null) return { ok: true };
  if (typeof v !== 'string') return { ok: false, erro: 'nome inválido' };
  if (CONTROLE.test(v)) return { ok: false, erro: 'nome com caractere de controle' };
  const nome = v.trim();
  if (nome.length > MAX_NOME) return { ok: false, erro: `nome com mais de ${MAX_NOME} caracteres` };
  return nome ? { ok: true, nome } : { ok: true };
}
