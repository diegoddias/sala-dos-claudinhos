// A medida do plano que o mod publica (POST /api/ponte/medida): as janelas de limite (5 horas e
// semanal), o contexto, o custo e o contexto dos subagentes. Só números e rótulos curtos: o formato
// é conferido campo a campo e o resto é descartado. Nada disso vai para log.

import type { Medida, MedidaAgente, MedidaJanela } from '../shared/types.ts';

const MAX_JANELAS = 6;
export const MAX_AGENTES_MEDIDOS = 12;
const KIND = /^[a-z0-9_]{1,40}$/;
const MODEL = /^[A-Za-z0-9._:@\[\]-]{1,100}$/;
const AGENT_ID = /^[A-Za-z0-9_@.:-]{1,120}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:?\d{2})$/;

const num = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const curto = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : undefined);
const pct1 = (n: number) => Math.round(n * 10) / 10;

function janela(v: unknown): MedidaJanela | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.kind !== 'string' || !KIND.test(o.kind) || !num(o.percentUsed, 10_000)) return null;
  if (o.resetsAt !== undefined && (typeof o.resetsAt !== 'string' || !ISO.test(o.resetsAt))) return null;
  return { kind: o.kind, percentUsed: pct1(o.percentUsed), ...(o.resetsAt ? { resetsAt: o.resetsAt as string } : {}) };
}

function agente(v: unknown): MedidaAgente | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.agentId !== 'string' || !AGENT_ID.test(o.agentId) || !num(o.used) || !num(o.measuredAt)) return null;
  if (o.model !== undefined && (typeof o.model !== 'string' || !MODEL.test(o.model))) return null;
  if (o.total !== undefined && (!num(o.total) || o.total === 0)) return null;
  const out: MedidaAgente = { agentId: o.agentId, used: Math.round(o.used), measuredAt: o.measuredAt };
  const descricao = curto(o.descricao, 120);
  const tipo = curto(o.tipo, 80);
  if (descricao) out.descricao = descricao;
  if (tipo) out.tipo = tipo;
  if (typeof o.model === 'string') out.model = o.model;
  if (typeof o.total === 'number') {
    out.total = Math.round(o.total);
    out.pct = pct1(Math.min(100, (out.used / out.total) * 100));
  }
  return out;
}

/** O corpo de POST /api/ponte/medida (sem o sessionId). Fora do formato: null. */
export function parseMedida(b: Record<string, unknown>): Medida | null {
  if (!Array.isArray(b.rateLimits) || b.rateLimits.length > MAX_JANELAS) return null;
  const rateLimits: MedidaJanela[] = [];
  for (const r of b.rateLimits) {
    const j = janela(r);
    if (!j) return null;
    rateLimits.push(j);
  }
  const c = b.context as Record<string, unknown> | undefined;
  if (!c || typeof c !== 'object' || Array.isArray(c) || !num(c.total) || c.total === 0) return null;
  if (c.used !== null && !num(c.used)) return null;
  if (c.pct !== null && !num(c.pct, 100)) return null;
  if (!num(b.measuredAt)) return null;
  if (b.model !== undefined && (typeof b.model !== 'string' || !MODEL.test(b.model))) return null;
  let cost: Medida['cost'];
  if (b.cost !== undefined) {
    const k = b.cost as Record<string, unknown> | null;
    if (!k || typeof k !== 'object' || !num(k.usd, 1e7)) return null;
    cost = { usd: Math.round(k.usd * 10_000) / 10_000 };
  }
  let agentes: MedidaAgente[] | undefined;
  if (b.agentes !== undefined) {
    if (!Array.isArray(b.agentes) || b.agentes.length > MAX_AGENTES_MEDIDOS) return null;
    agentes = [];
    for (const a of b.agentes) {
      const ok = agente(a);
      if (!ok) return null;
      agentes.push(ok);
    }
  }
  return {
    rateLimits,
    context: { used: c.used === null ? null : Math.round(c.used as number), total: Math.round(c.total), pct: c.pct === null ? null : pct1(c.pct as number) },
    ...(typeof b.model === 'string' ? { model: b.model } : {}),
    ...(cost ? { cost } : {}),
    measuredAt: b.measuredAt,
    ...(agentes?.length ? { agentes } : {}),
  };
}
