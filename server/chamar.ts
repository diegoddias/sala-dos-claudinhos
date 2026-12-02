// "Chamar uma conversa para a sala" e "tirar da sala", pela própria tela.
//
// A conta é dividida com outras pessoas: a lista da ponte (ponte-sessoes.json) decide o que a sala
// mostra. Aqui a sala só (1) lista as conversas locais que ainda não estão nela, com o mínimo para
// reconhecer (id, título curto, pasta, última atividade; nada da conversa), e (2) põe ou tira um id
// da lista, sempre pelo writeAllowlist (atômico) e nunca por cima de um arquivo fora do formato.

import { existsSync } from 'node:fs';
import type { SessionInfo } from '../shared/types.ts';
import { MAX_TITULO_CANDIDATA, UUID, validarNome, type CandidataSala } from '../shared/ponte-lista.ts';
import { readAllowlist, writeAllowlist, type AllowEntry } from './allowlist.ts';

/** no máximo isso na lista do seletor (a pessoa filtra por texto) */
export const MAX_CANDIDATAS = 1000;

function encurtar(t: string): string {
  const uma = t.replace(/\s+/g, ' ').trim();
  return uma.length > MAX_TITULO_CANDIDATA ? uma.slice(0, MAX_TITULO_CANDIDATA - 1).trimEnd() + '…' : uma;
}

/** As conversas locais que não estão na lista, mais recentes primeiro (o período é filtro da tela). */
export function candidatas(snapshot: readonly SessionInfo[], naLista: ReadonlyMap<string, unknown>, _agora?: number): CandidataSala[] {
  return snapshot
    .filter((s) => UUID.test(s.id) && !naLista.has(s.id.toLowerCase()))
    .sort((a, b) => b.lastActivity - a.lastActivity)
    .slice(0, MAX_CANDIDATAS)
    .map((s) => ({ id: s.id.toLowerCase(), titulo: encurtar(s.title), ...(s.cwd ? { cwd: s.cwd } : {}), lastActivity: s.lastActivity }));
}

export type Mudanca = { ok: true; entry: AllowEntry } | { ok: false; status: number; erro: string };

/** A lista atual. Ausente = vazia; fora do formato = recusa, sem tocar no arquivo. */
function listaAtual(file: string): AllowEntry[] | null {
  const list = readAllowlist(file);
  if (list) return list;
  return existsSync(file) ? null : [];
}

const FORA_DO_FORMATO: Mudanca = { ok: false, status: 409, erro: 'a lista da ponte está fora do formato; corrija o arquivo antes (não mexi nele)' };

/** Põe a conversa na lista. `existe` diz se o id está no SessionStore (só esses entram). */
export function chamar(file: string, rawId: unknown, rawNome: unknown, existe: (id: string) => boolean): Mudanca {
  if (typeof rawId !== 'string' || !UUID.test(rawId)) return { ok: false, status: 400, erro: 'sessionId inválido' };
  const id = rawId.toLowerCase();
  const nome = validarNome(rawNome);
  if (!nome.ok) return { ok: false, status: 400, erro: nome.erro };
  if (!existe(id)) return { ok: false, status: 404, erro: 'conversa não encontrada neste PC' };
  const list = listaAtual(file);
  if (!list) return FORA_DO_FORMATO;
  if (list.some((e) => e.id === id)) return { ok: false, status: 409, erro: 'essa conversa já está na sala' };
  const entry: AllowEntry = nome.nome ? { id, nome: nome.nome } : { id };
  writeAllowlist([...list, entry], file);
  return { ok: true, entry };
}

/** Troca o apelido (o nome da lista) de uma conversa da sala. Vazio = sem apelido (volta o título). */
export function renomear(file: string, rawId: unknown, rawNome: unknown): Mudanca {
  if (typeof rawId !== 'string' || !UUID.test(rawId)) return { ok: false, status: 400, erro: 'sessionId inválido' };
  const id = rawId.toLowerCase();
  const nome = validarNome(rawNome);
  if (!nome.ok) return { ok: false, status: 400, erro: nome.erro };
  const list = listaAtual(file);
  if (!list) return FORA_DO_FORMATO;
  if (!list.some((e) => e.id === id)) return { ok: false, status: 404, erro: 'essa conversa não está na sala' };
  const entry: AllowEntry = nome.nome ? { id, nome: nome.nome } : { id };
  writeAllowlist(
    list.map((e) => (e.id === id ? entry : e)),
    file,
  );
  return { ok: true, entry };
}

/** Tira a conversa da lista. */
export function tirar(file: string, rawId: unknown): Mudanca {
  if (typeof rawId !== 'string' || !UUID.test(rawId)) return { ok: false, status: 400, erro: 'sessionId inválido' };
  const id = rawId.toLowerCase();
  const list = listaAtual(file);
  if (!list) return FORA_DO_FORMATO;
  const entry = list.find((e) => e.id === id);
  if (!entry) return { ok: false, status: 404, erro: 'essa conversa não está na sala' };
  writeAllowlist(
    list.filter((e) => e.id !== id),
    file,
  );
  return { ok: true, entry };
}
