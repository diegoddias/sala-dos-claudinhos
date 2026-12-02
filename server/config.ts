// Configuração local da sala: config.local.json na pasta do projeto (fora do git) rodando o código;
// no pacote do plugin, config.json em %USERPROFILE%\.sala-dos-claudinhos (a pasta do plugin troca a
// cada atualização e pode ser só leitura).

import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKEN_DIR } from './token.ts';
import { EMPACOTADO } from './versao.ts';
import { DEFAULT_CONFIG, type AppConfig, type SessionOverride } from '../shared/types.ts';
import { isCostume } from '../shared/costume.ts';

export const CONFIG_PATH =
  process.env.SALA_CONFIG || (EMPACOTADO ? join(TOKEN_DIR, 'config.json') : fileURLToPath(new URL('../config.local.json', import.meta.url)));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function num(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
  return Math.min(max, Math.max(min, n));
}

/** Aceita só o formato esperado; qualquer outra coisa volta para o padrão. */
export function sanitizeConfig(input: unknown): AppConfig {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const sessions: Record<string, SessionOverride> = {};
  const raw = (o.sessions && typeof o.sessions === 'object' ? o.sessions : {}) as Record<string, unknown>;
  for (const [id, v] of Object.entries(raw)) {
    if (!UUID.test(id) || !v || typeof v !== 'object') continue;
    const s = v as Record<string, unknown>;
    const out: SessionOverride = {};
    if (typeof s.visible === 'boolean') out.visible = s.visible;
    if (typeof s.label === 'string' && s.label.trim()) out.label = s.label.trim().slice(0, 60);
    if (isCostume(s.costume)) out.costume = s.costume;
    if (Object.keys(out).length) sessions[id] = out;
  }
  return {
    onlyRecent: typeof o.onlyRecent === 'boolean' ? o.onlyRecent : DEFAULT_CONFIG.onlyRecent,
    hoursWindow: num(o.hoursWindow, DEFAULT_CONFIG.hoursWindow, 1, 24 * 30),
    maxAvatars: Math.round(num(o.maxAvatars, DEFAULT_CONFIG.maxAvatars, 1, 30)),
    sound: typeof o.sound === 'boolean' ? o.sound : DEFAULT_CONFIG.sound,
    sessions,
  };
}

export function loadConfig(): AppConfig {
  try {
    return sanitizeConfig(JSON.parse(readFileSync(CONFIG_PATH, 'utf8')));
  } catch {
    return sanitizeConfig({});
  }
}

export function saveConfig(cfg: AppConfig): void {
  mkdirSync(dirname(CONFIG_PATH), { recursive: true });
  const tmp = CONFIG_PATH + '.tmp';
  writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  renameSync(tmp, CONFIG_PATH);
}
