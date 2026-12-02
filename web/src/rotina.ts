// A sala reagindo ao trabalho: as regras puras (sem desenho), testadas em test/rotina.test.ts.
//   - o céu da janela pela hora local;
//   - a pilhinha de papel na mesa pelos arquivos mexidos hoje;
//   - o fim do expediente (todos de folga depois das 17h: conversa no sofá);
//   - o aceno na porta (dúvida esquecida há mais de 5 min);
//   - o pijama da madrugada.

import type { SessionInfo } from '../../shared/types.ts';

// ---------------------------------------------------------------------------
// Céu

/** As fases do céu: manhã clara, tarde, pôr do sol laranja, noite e madrugada (as duas escuras). */
export type DayPhase = 'madrugada' | 'manha' | 'tarde' | 'pordosol' | 'noite';

/** Horas decimais (17,5 = 17h30) em que cada fase começa. */
export const FASES: ReadonlyArray<[number, DayPhase]> = [
  [0, 'madrugada'],
  [5.5, 'manha'],
  [12, 'tarde'],
  [17.5, 'pordosol'],
  [18.5, 'noite'],
];

/** A fase do céu de uma hora decimal (0–24). */
export function faseDaHora(h: number): DayPhase {
  const x = ((h % 24) + 24) % 24;
  let fase: DayPhase = 'madrugada';
  for (const [ini, f] of FASES) if (x >= ini) fase = f;
  return fase;
}

/** A fase do céu de um instante, pela hora local do navegador. */
export function dayPhase(d: Date): DayPhase {
  return faseDaHora(d.getHours() + d.getMinutes() / 60);
}

export function isNight(p: DayPhase): boolean {
  return p === 'noite' || p === 'madrugada';
}

/** Céu com estrelas (as que piscam). */
export function temEstrelas(p: DayPhase): boolean {
  return isNight(p);
}

// ---------------------------------------------------------------------------
// Mesa com papel

/**
 * A pilhinha de papel na mesa: aparece com o primeiro arquivo mexido hoje e cresce uma vez só, a partir de
 * {@link PILHA_ALTA} arquivos. Nunca passa disso (é enfeite discreto, não bagunça).
 */
export const PILHA_ALTA = 10;
export type NivelBagunca = 0 | 1 | 2;

export function nivelDaBagunca(arquivos: number): NivelBagunca {
  if (!(arquivos > 0)) return 0;
  return arquivos >= PILHA_ALTA ? 2 : 1;
}

/**
 * Os arquivos mexidos hoje de uma conversa, segundo /api/dia. Números de outro dia (a sala aberta virou a
 * meia-noite antes de a próxima leitura chegar) valem zero: virou o dia, mesa limpa.
 */
export function arquivosDeHoje(resp: { dia: string; sessoes: Array<{ sessionId: string; arquivos: number }> } | null, id: string, hoje: string): number {
  if (!resp || resp.dia !== hoje) return 0;
  return resp.sessoes.find((s) => s.sessionId === id)?.arquivos ?? 0;
}

// ---------------------------------------------------------------------------
// Folga, fim do expediente e pijama

type Estado = Pick<SessionInfo, 'state' | 'activity'>;

/** De folga de verdade: parado e sem esperar tarefa em segundo plano (que conta como na lida). */
export function deFolga(s: Estado): boolean {
  return s.state === 'PARADO' && s.activity?.kind !== 'esperando';
}

/** A partir desta hora a folga geral vira fim do expediente. */
export const EXPEDIENTE_ACABA = 17;
/** Todos de folga há mais disto. */
export const EXPEDIENTE_FOLGA_MS = 2 * 60_000;

/**
 * Fim do expediente: depois das 17h, com dois ou mais claudinhos na sala, todos de folga há mais de 2 min
 * (pelo último movimento de cada conversa). Basta um voltar a trabalhar para acabar.
 */
export function fimDoExpediente(lista: Array<Estado & Pick<SessionInfo, 'lastActivity'>>, agora: number, hora: number): boolean {
  if (hora < EXPEDIENTE_ACABA || lista.length < 2) return false;
  return lista.every((s) => deFolga(s) && agora - s.lastActivity > EXPEDIENTE_FOLGA_MS);
}

/** Na roda do fim do expediente, quem está "falando" agora (os outros escutam). Um a cada 1,6 s. */
export const FALA_S = 1.6;
export function quemFala(t: number, n: number): number {
  if (n <= 0) return -1;
  return Math.floor(t / FALA_S) % n;
}

/** De madrugada (0h–5h) quem está de folga aparece de pijama, com gorro de dormir. */
export function dePijama(hora: number, s: Estado): boolean {
  return hora >= 0 && hora < 5 && deFolga(s);
}

// ---------------------------------------------------------------------------
// Aceno na porta

/** Dúvida sem resposta há mais disto: vai até a porta e acena. */
export const ACENO_MS = 5 * 60_000;

/**
 * Desde quando a conversa está com dúvida. `antes` é o que já se sabia: continua valendo enquanto a dúvida
 * dura. Uma dúvida que já estava aberta quando a sala abriu conta do último movimento da conversa (a pergunta);
 * uma que começa com a sala aberta conta de agora. Sem dúvida, undefined.
 */
export function inicioDaDuvida(antes: number | undefined, s: Pick<SessionInfo, 'state' | 'lastActivity'>, agora: number, primeiraOlhada: boolean): number | undefined {
  if (s.state !== 'DUVIDA') return undefined;
  if (antes !== undefined) return antes;
  return primeiraOlhada ? Math.min(agora, s.lastActivity) : agora;
}

/** Acena na porta: dúvida aberta há mais de 5 min e o crachá dele não foi aberto desde que a dúvida começou. */
export function deveAcenar(desde: number | undefined, agora: number, crachaAberto: boolean): boolean {
  return desde !== undefined && !crachaAberto && agora - desde > ACENO_MS;
}
