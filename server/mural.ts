// Mural de recados: bilhetes curtos pregados no quadro de cortiça da sala. Guardados em
// %USERPROFILE%\.sala-dos-claudinhos\mural-<porta>.json, com gravação atômica (temporário + rename), como a fila.
// Entregar um bilhete a um claudinho NÃO passa por aqui: a tela manda o texto pela rota de sempre
// (/api/ponte/enviar, com as mesmas checagens do crachá) e só depois marca o bilhete como entregue,
// e o servidor confere que essa resposta existe mesmo na fila daquela conversa, com o mesmo texto.
// O texto nunca vai para log.

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Tamanho máximo de um bilhete (caracteres). */
export const MAX_BILHETE = 280;
/** Quantos bilhetes cabem no mural; o mais velho sai quando passa disso. */
export const MAX_BILHETES = 30;
/** Cores de papelzinho (índice na paleta do front). */
export const CORES_BILHETE = 5;

export interface Entrega {
  sessionId: string;
  /** apelido ou título de quem recebeu, na hora da entrega */
  nome: string;
  /** a resposta da fila que levou o texto */
  replyId: string;
  em: number;
}

export interface Bilhete {
  id: string;
  texto: string;
  cor: number;
  criadoEm: number;
  entregue?: Entrega;
}

export interface MuralSalvo {
  versao: 1;
  bilhetes: Bilhete[];
}

/**
 * Caracteres de controle (menos a quebra de linha) e os que viram o sentido do texto (bidi). Bilhete com
 * qualquer um deles é recusado, não limpo: o que se vê no mural é o que foi escrito.
 */
// eslint-disable-next-line no-control-regex
const PROIBIDOS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

export type Validacao = { ok: true; texto: string } | { ok: false; erro: string };

/** O texto de um bilhete: string, sem controle, de 1 a {@link MAX_BILHETE} caracteres (sem os espaços das pontas). */
export function validarBilhete(raw: unknown): Validacao {
  if (typeof raw !== 'string') return { ok: false, erro: 'escreva o bilhete' };
  const texto = raw.replace(/\r\n?/g, '\n').trim();
  if (!texto) return { ok: false, erro: 'escreva o bilhete' };
  if (PROIBIDOS.test(texto)) return { ok: false, erro: 'o bilhete tem um caractere que não dá para pregar' };
  if ([...texto].length > MAX_BILHETE) return { ok: false, erro: `bilhete maior que ${MAX_BILHETE} caracteres` };
  return { ok: true, texto };
}

export function validarCor(raw: unknown): number | null {
  if (raw === undefined) return 0;
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < CORES_BILHETE ? raw : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Um bilhete lido do disco, conferido campo a campo (fora do formato = null). */
export function bilheteDoDisco(v: unknown): Bilhete | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Record<string, unknown>;
  if (typeof b.id !== 'string' || !UUID.test(b.id)) return null;
  const t = validarBilhete(b.texto);
  if (!t.ok || t.texto !== b.texto) return null;
  const cor = validarCor(b.cor);
  if (cor === null || typeof b.criadoEm !== 'number' || !Number.isFinite(b.criadoEm)) return null;
  const out: Bilhete = { id: b.id, texto: t.texto, cor, criadoEm: b.criadoEm };
  if (b.entregue !== undefined) {
    const e = b.entregue as Record<string, unknown>;
    if (!e || typeof e !== 'object' || typeof e.sessionId !== 'string' || !UUID.test(e.sessionId)) return null;
    if (typeof e.nome !== 'string' || typeof e.replyId !== 'string' || typeof e.em !== 'number') return null;
    out.entregue = { sessionId: e.sessionId.toLowerCase(), nome: e.nome.slice(0, 80), replyId: e.replyId, em: e.em };
  }
  return out;
}

/** O conteúdo do arquivo do mural: fora do formato, mural vazio. */
export function lerMural(json: unknown): Bilhete[] {
  if (!json || typeof json !== 'object' || (json as MuralSalvo).versao !== 1 || !Array.isArray((json as MuralSalvo).bilhetes)) return [];
  const out: Bilhete[] = [];
  const vistos = new Set<string>();
  for (const v of (json as MuralSalvo).bilhetes) {
    const b = bilheteDoDisco(v);
    if (b && !vistos.has(b.id)) {
      vistos.add(b.id);
      out.push(b);
    }
  }
  return out.slice(-MAX_BILHETES);
}

export class Mural {
  private bilhetes: Bilhete[] = [];
  private arquivo: string | undefined;
  private agora: () => number;

  /** Sem `arquivo`, fica só na memória (testes). */
  constructor(arquivo?: string, agora: () => number = Date.now) {
    this.arquivo = arquivo;
    this.agora = agora;
    if (!arquivo) return;
    try {
      this.bilhetes = lerMural(JSON.parse(readFileSync(arquivo, 'utf8')));
    } catch {
      /* primeira vez, ou arquivo estragado: começa vazio */
    }
  }

  lista(): Bilhete[] {
    return this.bilhetes.map((b) => ({ ...b, ...(b.entregue ? { entregue: { ...b.entregue } } : {}) }));
  }

  pregar(textoRaw: unknown, corRaw: unknown): { ok: true; bilhete: Bilhete } | { ok: false; erro: string } {
    const t = validarBilhete(textoRaw);
    if (!t.ok) return t;
    const cor = validarCor(corRaw);
    if (cor === null) return { ok: false, erro: 'cor fora do formato' };
    const bilhete: Bilhete = { id: randomUUID(), texto: t.texto, cor, criadoEm: this.agora() };
    this.bilhetes.push(bilhete);
    while (this.bilhetes.length > MAX_BILHETES) this.bilhetes.shift();
    this.salvar();
    return { ok: true, bilhete: { ...bilhete } };
  }

  tirar(id: unknown): boolean {
    const i = this.bilhetes.findIndex((b) => b.id === id);
    if (i < 0) return false;
    this.bilhetes.splice(i, 1);
    this.salvar();
    return true;
  }

  achar(id: unknown): Bilhete | undefined {
    return typeof id === 'string' ? this.bilhetes.find((b) => b.id === id) : undefined;
  }

  /** Marca como entregue (quem chama já conferiu a resposta na fila). Já entregue: não muda. */
  marcarEntregue(id: string, e: Omit<Entrega, 'em'>): Bilhete | null {
    const b = this.achar(id);
    if (!b || b.entregue) return null;
    b.entregue = { ...e, nome: e.nome.slice(0, 80), em: this.agora() };
    this.salvar();
    return { ...b, entregue: { ...b.entregue } };
  }

  private salvar(): void {
    if (!this.arquivo) return;
    try {
      mkdirSync(dirname(this.arquivo), { recursive: true, mode: 0o700 });
      const tmp = `${this.arquivo}.${process.pid}.tmp`;
      const corpo: MuralSalvo = { versao: 1, bilhetes: this.bilhetes };
      writeFileSync(tmp, JSON.stringify(corpo) + '\n', { encoding: 'utf8', mode: 0o600 });
      renameSync(tmp, this.arquivo);
    } catch (err) {
      console.error('[sala] não gravei o mural:', (err as Error)?.name ?? 'Error');
    }
  }
}
