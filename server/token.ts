// Token secreto da ponte: gerado uma vez em %USERPROFILE%\.sala-dos-claudinhos\token.
// O servidor injeta o token na página que serve; o mod sala-ponte lê o arquivo.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const TOKEN_DIR = process.env.SALA_HOME || join(homedir(), '.sala-dos-claudinhos');
export const TOKEN_FILE = join(TOKEN_DIR, 'token');

export function ensureToken(file = TOKEN_FILE): string {
  try {
    const t = readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(t)) return t;
  } catch {
    /* ainda não existe */
  }
  const t = randomBytes(32).toString('hex');
  mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
  // flag 'w' com mode 600: no Windows a pasta do perfil já é só do usuário.
  writeFileSync(file, t + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows ignora */
  }
  return t;
}
