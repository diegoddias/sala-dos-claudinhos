// Posição e tamanho da janela do crachá: arrastar, redimensionar, lembrar e caber na tela.
// Funções puras (sem DOM), testadas em test/geometry.test.ts.

export interface Geo {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Viewport {
  w: number;
  h: number;
}

/** Tamanho mínimo da janela. */
export const MIN_W = 420;
export const MIN_H = 320;
/** Tamanho padrão (o da janela centralizada). */
export const DEFAULT_W = 720;
export const DEFAULT_H = 680;
/** Tamanho máximo, em fração da tela (o mesmo de antes: 92vw × 86vh). */
export const MAX_W_FRAC = 0.92;
export const MAX_H_FRAC = 0.86;
/** Altura da barra do crachá: ela nunca sai da tela, para dar sempre para arrastar de volta. */
export const HEADER_H = 44;
/** Quanto da barra fica visível, no mínimo, na horizontal. */
export const KEEP_VISIBLE_X = 160;
/** Até essa largura de tela (a mesma do @media do CSS) a janela ocupa a largura toda e não se arrasta. */
export const MOBILE_MAX = 640;

export const STORAGE_KEY = 'sala.cracha.geo';

export type ResizeDir = 'direita' | 'baixo' | 'canto';

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function isMobile(vp: Viewport): boolean {
  return vp.w <= MOBILE_MAX;
}

export function maxSize(vp: Viewport): { w: number; h: number } {
  // nunca maior que a tela; o mínimo só vale se a tela couber
  return {
    w: Math.min(vp.w, Math.max(MIN_W, Math.floor(vp.w * MAX_W_FRAC))),
    h: Math.min(vp.h, Math.max(MIN_H, Math.floor(vp.h * MAX_H_FRAC))),
  };
}

/** Tamanho dentro de [mínimo, máximo] e barra sempre alcançável dentro da tela. */
export function clampGeo(g: Geo, vp: Viewport): Geo {
  const max = maxSize(vp);
  const w = Math.round(clampN(g.w, Math.min(MIN_W, max.w), max.w));
  const h = Math.round(clampN(g.h, Math.min(MIN_H, max.h), max.h));
  const keep = Math.min(KEEP_VISIBLE_X, w);
  const x = Math.round(clampN(g.x, keep - w, vp.w - keep));
  const y = Math.round(clampN(g.y, 0, Math.max(0, vp.h - HEADER_H)));
  return { x, y, w, h };
}

/**
 * Para abrir (ou depois de a tela mudar de tamanho): além de clampGeo, a janela inteira fica dentro da
 * tela. Arrastando, ela pode sair em parte; ao reabrir, volta inteira (ex.: monitor girado para retrato).
 */
export function fitGeo(g: Geo, vp: Viewport): Geo {
  const c = clampGeo(g, vp);
  return { ...c, x: Math.round(clampN(c.x, 0, Math.max(0, vp.w - c.w))), y: Math.round(clampN(c.y, 0, Math.max(0, vp.h - c.h))) };
}

/** Janela no tamanho padrão, no meio da tela. */
export function centered(vp: Viewport): Geo {
  const max = maxSize(vp);
  const w = Math.min(DEFAULT_W, max.w);
  const h = Math.min(DEFAULT_H, max.h);
  return clampGeo({ x: Math.round((vp.w - w) / 2), y: Math.round((vp.h - h) / 2), w, h }, vp);
}

/** Arrastar pela barra. */
export function moveGeo(start: Geo, dx: number, dy: number, vp: Viewport): Geo {
  return clampGeo({ ...start, x: start.x + dx, y: start.y + dy }, vp);
}

/** Puxar a borda direita, a de baixo ou o canto. A janela não passa da borda da tela. */
export function resizeGeo(start: Geo, dir: ResizeDir, dx: number, dy: number, vp: Viewport): Geo {
  let w = start.w;
  let h = start.h;
  if (dir !== 'baixo') w = Math.min(start.w + dx, vp.w - Math.max(0, start.x));
  if (dir !== 'direita') h = Math.min(start.h + dy, vp.h - Math.max(0, start.y));
  return clampGeo({ ...start, w, h }, vp);
}

/** Lê o que foi guardado. Qualquer coisa estranha = nada guardado. */
export function parseGeo(text: string | null | undefined): Geo | null {
  if (!text) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const nums = [o.x, o.y, o.w, o.h];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  if ((o.w as number) <= 0 || (o.h as number) <= 0) return null;
  return { x: o.x as number, y: o.y as number, w: o.w as number, h: o.h as number };
}

export function serializeGeo(g: Geo): string {
  return JSON.stringify({ x: Math.round(g.x), y: Math.round(g.y), w: Math.round(g.w), h: Math.round(g.h) });
}

/** Onde abrir: o que foi guardado (ajustado à tela de agora) ou no meio. */
export function restoreGeo(saved: string | null | undefined, vp: Viewport): Geo {
  const g = parseGeo(saved);
  return g ? fitGeo(g, vp) : centered(vp);
}

/** localStorage pode não existir ou lançar (janela anônima, dados bloqueados): nunca quebra. */
export function loadSaved(storage: Pick<Storage, 'getItem'> | undefined): string | null {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function saveGeo(storage: Pick<Storage, 'setItem'> | undefined, g: Geo): boolean {
  try {
    storage?.setItem(STORAGE_KEY, serializeGeo(g));
    return !!storage;
  } catch {
    return false;
  }
}

export function forgetGeo(storage: Pick<Storage, 'removeItem'> | undefined): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    /* nada a fazer */
  }
}
