// Quem entra na sala: decisão pura, usada pelo front e testada.

import type { AppConfig, SessionInfo } from './types.ts';

export type VisibilityMode = 'auto' | 'sempre' | 'nunca';

export function modeOf(cfg: AppConfig, id: string): VisibilityMode {
  const v = cfg.sessions[id]?.visible;
  return v === true ? 'sempre' : v === false ? 'nunca' : 'auto';
}

/**
 * Regras:
 * - "nunca" fica de fora; "sempre" entra (e conta no limite).
 * - No automático, arquivadas ficam de fora; com "só as ativas", entra quem mexeu dentro da janela
 *   ou quem está trabalhando / com dúvida agora.
 * - Ordem: fixadas, depois quem precisa de atenção, depois a mais recente.
 */
export function pickVisible(sessions: SessionInfo[], cfg: AppConfig, now: number): SessionInfo[] {
  const windowMs = cfg.hoursWindow * 3600_000;
  const pinned: SessionInfo[] = [];
  const auto: SessionInfo[] = [];
  for (const s of sessions) {
    const mode = modeOf(cfg, s.id);
    if (mode === 'nunca') continue;
    if (mode === 'sempre') {
      pinned.push(s);
      continue;
    }
    if (s.archived) continue;
    if (cfg.onlyRecent && now - s.lastActivity > windowMs && s.state === 'PARADO') continue;
    auto.push(s);
  }
  const rank = (s: SessionInfo) => (s.state === 'DUVIDA' ? 0 : s.state === 'TRABALHANDO' ? 1 : 2);
  auto.sort((a, b) => rank(a) - rank(b) || b.lastActivity - a.lastActivity);
  pinned.sort((a, b) => b.lastActivity - a.lastActivity);
  return [...pinned, ...auto].slice(0, Math.max(cfg.maxAvatars, pinned.length));
}
