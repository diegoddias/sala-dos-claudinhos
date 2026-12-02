import { describe, expect, it } from 'vitest';
import { pickVisible } from '../shared/visibility.ts';
import { DEFAULT_CONFIG, type AppConfig, type SessionInfo } from '../shared/types.ts';
import { sanitizeConfig } from '../server/config.ts';

const NOW = Date.parse('2026-01-10T12:00:00Z');
const H = 3600_000;

function s(id: string, hoursAgo: number, state: SessionInfo['state'] = 'PARADO', extra: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    projectSlug: 'p',
    title: id,
    titleSource: 'custom-title',
    state,
    stateReason: '',
    lastActivity: NOW - hoursAgo * H,
    subagents: [],
    archived: false,
    costume: 'gorro',
    filesTouched: [],
    ...extra,
  };
}

const cfg = (over: Partial<AppConfig> = {}): AppConfig => ({ ...DEFAULT_CONFIG, sessions: {}, ...over });

describe('pickVisible', () => {
  it('padrão: só as mexidas nas últimas 24h, mais recentes primeiro', () => {
    const list = [s('a', 1), s('b', 30), s('c', 2)];
    expect(pickVisible(list, cfg(), NOW).map((x) => x.title)).toEqual(['a', 'c']);
  });

  it('quem trabalha ou tem dúvida entra mesmo fora da janela, e vem antes', () => {
    const list = [s('a', 1), s('b', 30, 'DUVIDA'), s('c', 40, 'TRABALHANDO')];
    expect(pickVisible(list, cfg(), NOW).map((x) => x.title)).toEqual(['b', 'c', 'a']);
  });

  it('respeita o limite, "sempre" e "nunca"', () => {
    const list = [s('a', 1), s('b', 2), s('c', 3), s('d', 300)];
    const c = cfg({ maxAvatars: 2, sessions: { [list[0].id]: { visible: false }, [list[3].id]: { visible: true } } });
    expect(pickVisible(list, c, NOW).map((x) => x.title)).toEqual(['d', 'b']);
  });

  it('arquivada só aparece se fixada', () => {
    const list = [s('a', 1, 'PARADO', { archived: true })];
    expect(pickVisible(list, cfg(), NOW)).toEqual([]);
  });

  it('sem "só as ativas" mostra todas até o limite', () => {
    const list = [s('a', 100), s('b', 200)];
    expect(pickVisible(list, cfg({ onlyRecent: false }), NOW)).toHaveLength(2);
  });
});

describe('sanitizeConfig', () => {
  it('descarta lixo e limita números', () => {
    const c = sanitizeConfig({
      hoursWindow: -5,
      maxAvatars: 999,
      sound: 'sim',
      sessions: {
        'nao-e-uuid': { visible: true },
        '00000000-0000-4000-8000-000000000001': { visible: true, label: '  Meu  ', costume: 'foguete', extra: 1 },
      },
    });
    expect(c.hoursWindow).toBe(1);
    expect(c.maxAvatars).toBe(30);
    expect(c.sound).toBe(false);
    expect(c.sessions).toEqual({ '00000000-0000-4000-8000-000000000001': { visible: true, label: 'Meu' } });
  });
});
