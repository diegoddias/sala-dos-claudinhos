// Versão da sala. No pacote do plugin o esbuild troca __SALA_VERSAO__ pela versão do package.json;
// rodando o código direto (npm start), ela vem do package.json.

import { readFileSync } from 'node:fs';

declare const __SALA_VERSAO__: string | undefined;

function doPackageJson(): string {
  try {
    const v = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown }).version;
    return typeof v === 'string' ? v : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** true no servidor empacotado do plugin (um arquivo só, com o front ao lado em ./web) */
export const EMPACOTADO = typeof __SALA_VERSAO__ === 'string';
export const VERSAO: string = typeof __SALA_VERSAO__ === 'string' ? __SALA_VERSAO__ : doPackageJson();

/** Compara versões "1.2.3" (só números; o que não for número vale 0). <0: a é mais velha. */
export function compararVersoes(a: string, b: string): number {
  const pa = a.split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
