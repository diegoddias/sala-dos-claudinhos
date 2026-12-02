// Consumo: limites do plano (janela de 5 h e semanal), contexto de cada claudinho e tokens do dia.
// Funções puras (formatação pt-BR, escolha da medida mais nova, cores), testadas em test/consumo-web.test.ts.

import type { Medida, MedidaJanela, SessionInfo } from '../../shared/types.ts';

const NUM = new Intl.NumberFormat('pt-BR');
const DEC1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const USD = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1234567 → "1.234.567" */
export function numeroPtBR(n: number): string {
  return NUM.format(Math.round(n));
}

/**
 * Compacto em pt-BR: 950 → "950", 12_300 → "12,3 mil", 1_234_567 → "1,2 mi", 3_400_000_000 → "3,4 bi".
 * Uma casa decimal só abaixo de 100 na unidade (123,4 mi vira "123 mi").
 */
export function compacto(n: number): string {
  const v = Math.max(0, n);
  const unid: Array<[number, string]> = [[1e3, 'mil'], [1e6, 'mi'], [1e9, 'bi']];
  if (Math.round(v) < 1000) return NUM.format(Math.round(v));
  for (let i = 0; i < unid.length; i++) {
    const [d, u] = unid[i];
    const x = v / d;
    const r = x >= 100 ? Math.round(x) : Math.round(x * 10) / 10;
    // 999.960 vira "1 mi", não "1.000 mil"
    if (r >= 1000 && i < unid.length - 1) continue;
    return `${x >= 100 ? NUM.format(r) : DEC1.format(r)} ${u}`;
  }
  return NUM.format(Math.round(v));
}

/** Tokens de contexto: 142_300 → "142k", 1_000_000 → "1M", 950 → "950". */
export function kTokens(n: number): string {
  if (n >= 1e6) return `${DEC1.format(Math.round(n / 1e5) / 10)}M`;
  if (n >= 1e3) return `${NUM.format(Math.round(n / 1e3))}k`;
  return NUM.format(Math.round(n));
}

/** Percentual pt-BR com no máximo uma casa: 63 → "63%", 7,5 → "7,5%". */
export function pct(p: number): string {
  return `${DEC1.format(Math.round(p * 10) / 10)}%`;
}

export function dolares(usd: number): string {
  return USD.format(usd);
}

/** Verde até 70%, amarelo até 90%, vermelho acima. */
export type Nivel = 'ok' | 'atencao' | 'critico';
export function nivelDe(p: number): Nivel {
  return p >= 90 ? 'critico' : p >= 70 ? 'atencao' : 'ok';
}

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const FUSO = 'America/Sao_Paulo';
const partesFmt = new Intl.DateTimeFormat('en-US', { timeZone: FUSO, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' });
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function partes(ms: number): { dia: string; semana: number; hh: string; mm: string } {
  const p = Object.fromEntries(partesFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, semana: WD[p.weekday] ?? 0, hh: p.hour, mm: p.minute };
}

/**
 * Quando a janela zera, no horário de São Paulo: "18:40" se for hoje; "amanhã 09:00"; "seg 09:00" dentro de
 * uma semana. `curto` (para o telão): "18:40", "SEG 9H".
 */
export function quandoZera(iso: string | undefined, agora: number, curto = false): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const a = partes(agora);
  const z = partes(t);
  const hora = `${z.hh}:${z.mm}`;
  if (z.dia === a.dia) return hora;
  if (curto) return `${DIAS[z.semana].toUpperCase().replace('SÁB', 'SAB')} ${Number(z.hh)}H`;
  if (t - agora < 36 * 3600_000 && partes(agora + 24 * 3600_000).dia === z.dia) return `amanhã ${hora}`;
  return `${DIAS[z.semana]} ${hora}`;
}

export interface Plano {
  cinco?: MedidaJanela;
  semana?: MedidaJanela;
  /** de quando é a medida usada (ms) */
  em: number;
  /** a sessão que mandou */
  sessionId: string;
}

/** As janelas são da conta: vale a medida mais nova entre todas as sessões que têm alguma janela. */
export function planoDaSala(sessions: SessionInfo[]): Plano | null {
  let best: { s: SessionInfo; m: Medida } | null = null;
  for (const s of sessions) {
    const m = s.medida;
    if (!m || !Array.isArray(m.rateLimits) || !m.rateLimits.length) continue;
    if (!best || (m.measuredAt ?? 0) > (best.m.measuredAt ?? 0)) best = { s, m };
  }
  if (!best) return null;
  const j = (k: string) => best!.m.rateLimits.find((r) => r.kind === k && Number.isFinite(r.percentUsed));
  const cinco = j('five_hour');
  const semana = j('seven_day');
  if (!cinco && !semana) return null;
  return { ...(cinco ? { cinco } : {}), ...(semana ? { semana } : {}), em: best.m.measuredAt, sessionId: best.s.id };
}

export interface Contexto {
  usado: number;
  total?: number;
  /** 0–100 */
  pct?: number;
  /** veio do mod (exato) ou do transcript (estimativa) */
  fonte: 'mod' | 'transcript';
}

/** Contexto de uma sessão: o do mod quando há; senão a estimativa do transcript. */
export function contextoDe(s: SessionInfo): Contexto | null {
  const c = s.medida?.context;
  if (c && typeof c.used === 'number' && c.used >= 0) {
    const p = typeof c.pct === 'number' ? c.pct : c.total > 0 ? (c.used / c.total) * 100 : undefined;
    return { usado: c.used, ...(c.total > 0 ? { total: c.total } : {}), ...(p !== undefined ? { pct: p } : {}), fonte: 'mod' };
  }
  if (s.consumo?.contexto) return { usado: s.consumo.contexto, fonte: 'transcript' };
  return null;
}

/** "contexto 142k / 200k · 71%", ou "contexto ~142k" sem a janela. */
export function textoContexto(c: Contexto): string {
  if (c.total && c.pct !== undefined) return `contexto ${kTokens(c.usado)} / ${kTokens(c.total)} · ${pct(c.pct)}`;
  return `contexto ~${kTokens(c.usado)}`;
}

/** Linha curta do plano: "Plano: 5h 63% · semana 41%". */
export function textoPlano(p: Plano | null): string {
  if (!p) return 'Plano: sem medida ainda';
  const partes: string[] = [];
  if (p.cinco) partes.push(`5h ${pct(p.cinco.percentUsed)}`);
  if (p.semana) partes.push(`semana ${pct(p.semana.percentUsed)}`);
  return `Plano: ${partes.join(' · ')}`;
}

/**
 * Avisos de limite: devolve as faixas (80, 95) que uma janela acabou de passar. `vistos` guarda, por janela
 * e por ciclo (resetsAt), a maior faixa já avisada; muda no lugar.
 */
export function faixasCruzadas(p: Plano | null, vistos: Map<string, number>): Array<{ kind: string; faixa: number; pct: number }> {
  const out: Array<{ kind: string; faixa: number; pct: number }> = [];
  if (!p) return out;
  for (const j of [p.cinco, p.semana]) {
    if (!j) continue;
    const chave = `${j.kind}|${j.resetsAt ?? ''}`;
    const antes = vistos.get(chave);
    const faixa = j.percentUsed >= 95 ? 95 : j.percentUsed >= 80 ? 80 : 0;
    vistos.set(chave, Math.max(antes ?? 0, faixa));
    // a primeira leitura de um ciclo não avisa o que já estava assim antes de a sala abrir
    if (antes === undefined) continue;
    if (faixa > antes) out.push({ kind: j.kind, faixa, pct: j.percentUsed });
  }
  return out;
}

const dataFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' });

/** Por extenso, para o painel: "hoje às 18:40", "amanhã às 09:00", "seg, 07/12 às 09:00". */
export function zeraPorExtenso(iso: string | undefined, agora: number): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const a = partes(agora);
  const z = partes(t);
  const hora = `${z.hh}:${z.mm}`;
  if (z.dia === a.dia) return `hoje às ${hora}`;
  if (partes(agora + 24 * 3600_000).dia === z.dia) return `amanhã às ${hora}`;
  return `${DIAS[z.semana]}, ${dataFmt.format(new Date(t))} às ${hora}`;
}

/** "agora", "há 3 min", "há 2 h". */
export function haQuanto(ms: number, agora: number): string {
  const s = Math.max(0, Math.round((agora - ms) / 1000));
  if (s < 30) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  return `há ${Math.round(m / 60)} h`;
}
