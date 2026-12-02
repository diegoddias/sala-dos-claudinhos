// npm run plugin: gera o pacote do plugin em plugin/sala-dos-claudinhos a partir do código.
//
//   servidor/sala.mjs      o servidor inteiro num arquivo só (esbuild, node, ESM)
//   servidor/iniciar.mjs   o iniciador (sobe desacoplado, reinicia, "sempre no ar")
//   servidor/vigia.ps1     a vigia do "sempre no ar" (Windows)
//   servidor/vigia.mjs     a vigia do "sempre no ar" (macOS e Linux)
//   servidor/web/          o front construído (vite)
//   hooks/ponte.ts         cópia de mod/sala-ponte/hooks/register.ts (a ponte de sempre)
//   .claude-plugin/plugin.json  com a versão do package.json
//
// O resto do pacote (hooks/register.ts, a skill, o README) é escrito à mão e não é tocado aqui.

import { build as vite } from 'vite';
import { build as esbuild } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const pacote = join(raiz, 'plugin', 'sala-dos-claudinhos');
const servidor = join(pacote, 'servidor');
const versao = (JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')) as { version: string }).version;

console.log(`[plugin] versão ${versao}`);

// 1. o front
await vite({ configFile: join(raiz, 'vite.config.ts'), logLevel: 'warn' });

// 2. o servidor e o iniciador, um arquivo cada
rmSync(servidor, { recursive: true, force: true });
mkdirSync(servidor, { recursive: true });
const comum = {
  bundle: true,
  platform: 'node' as const,
  format: 'esm' as const,
  target: 'node22',
  define: { __SALA_VERSAO__: JSON.stringify(versao) },
  legalComments: 'none' as const,
  logLevel: 'warning' as const,
  banner: { js: `// Sala dos Claudinhos ${versao}: gerado por npm run plugin a partir do código. Não edite aqui.` },
};
await esbuild({ ...comum, entryPoints: [join(raiz, 'server', 'index.ts')], outfile: join(servidor, 'sala.mjs') });
await esbuild({ ...comum, entryPoints: [join(raiz, 'server', 'iniciar-cli.ts')], outfile: join(servidor, 'iniciar.mjs') });

// 3. as vigias (a do Windows com BOM: o PowerShell 5.1 lê UTF-8 sem BOM como ANSI) e o front
writeFileSync(join(servidor, 'vigia.ps1'), '﻿' + readFileSync(join(raiz, 'scripts', 'vigia-plugin.ps1'), 'utf8'), 'utf8');
cpSync(join(raiz, 'scripts', 'vigia-plugin.mjs'), join(servidor, 'vigia.mjs'));
cpSync(join(raiz, 'web', 'dist'), join(servidor, 'web'), { recursive: true });

// 4. a ponte, igual à do mod, sem o comando e o session.start dele (entre <so-no-mod> e
//    </so-no-mod>): o plugin tem os seus, e o validador recusa dois hooks no mesmo evento
const doMod = readFileSync(join(raiz, 'mod', 'sala-ponte', 'hooks', 'register.ts'), 'utf8').replace(/\r\n/g, '\n');
const ponte = doMod.replace(/[ \t]*\/\/ <so-no-mod>[\s\S]*?\/\/ <\/so-no-mod>\n/, '');
if (ponte === doMod || ponte.includes("on('session.start'") || ponte.includes("on('command.run'")) {
  throw new Error('não achei as marcas <so-no-mod> na ponte');
}
writeFileSync(
  join(pacote, 'hooks', 'ponte.ts'),
  `// Gerado por npm run plugin: cópia de mod/sala-ponte/hooks/register.ts sem o comando e o\n// session.start do mod (o plugin tem os seus, em register.ts). Não edite aqui.\n\n${ponte}`,
  'utf8',
);

// 5. a versão no manifesto
const manifesto = join(pacote, '.claude-plugin', 'plugin.json');
const m = JSON.parse(readFileSync(manifesto, 'utf8')) as Record<string, unknown>;
m.version = versao;
writeFileSync(manifesto, JSON.stringify(m, null, 2) + '\n', 'utf8');

for (const f of ['sala.mjs', 'iniciar.mjs', 'vigia.ps1', 'vigia.mjs', join('web', 'index.html')]) {
  if (!existsSync(join(servidor, f))) throw new Error(`faltou ${f}`);
}
console.log(`[plugin] pronto em ${pacote}`);
