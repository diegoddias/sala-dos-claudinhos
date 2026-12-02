// Servidor local da Sala dos Claudinhos: liga as peças e escuta só em 127.0.0.1.
// Não faz chamada de rede. Não registra conteúdo de conversa nem de resposta.
// As rotas ficam em app.ts.

import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionStore } from './sessions.ts';
import { loadConfig, saveConfig } from './config.ts';
import { ensureToken, TOKEN_DIR } from './token.ts';
import { Ponte } from './ponte.ts';
import { Allowlist, ALLOWLIST_FILE } from './allowlist.ts';
import { createApp } from './app.ts';
import { purgeAttachments } from './anexos.ts';
import { readUserSkills } from './comandos.ts';
import { Consumo } from './consumo.ts';
import { Dia } from './dia.ts';
import { readUserAgents } from './escolha.ts';
import { escolherPastaWindows } from './escolherPasta.ts';
import { Mural } from './mural.ts';
import { VERSAO } from './versao.ts';

const HOST = '127.0.0.1';
// --porta N na linha de comando vale mais que SALA_PORT (o iniciador do plugin passa as duas)
const argPorta = process.argv.indexOf('--porta');
const PORT = Number((argPorta > 0 ? process.argv[argPorta + 1] : '') || process.env.SALA_PORT || process.env.PORT || 4777);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  console.error('[sala] porta inválida (use 1024 a 65535)');
  process.exit(2);
}

/** O front construído: ao lado do servidor empacotado (./web) ou, no código, web/dist. */
function pastaDoFront(): string {
  for (const rel of ['./web/', '../web/dist/']) {
    const p = normalize(fileURLToPath(new URL(rel, import.meta.url)));
    if (existsSync(join(p, 'index.html'))) return p;
  }
  return normalize(fileURLToPath(new URL('../web/dist/', import.meta.url)));
}

const ANEXOS_DIR = join(TOKEN_DIR, 'anexos');

/** Abre o link claude:// no app, sem shell (o link vai como um argumento só). */
function abrirLink(url: string): void {
  if (!/^claude:\/\/code\/new\?folder=[^\s"]+$/.test(url)) throw new Error('link inesperado');
  // no Windows, o explorer.exe chamado pelo servidor não entregava o link ao app; o FileProtocolHandler entrega
  const [cmd, args] =
    process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  execFile(cmd, args, { windowsHide: true }, (err) => {
    if (err) console.error('[sala] não abri o app:', err.name);
  });
}
const WINDOWS = process.platform === 'win32';
const store = new SessionStore();
// tokens por sessão: leitura incremental dos transcripts, só das sessões que a sala mostra
const consumo = new Consumo(store);
setInterval(() => consumo.podar(), 5 * 60_000).unref();
// números de hoje (Claude do dia e conquistas): a mesma leitura incremental
const dia = new Dia(store);
setInterval(() => dia.podar(), 5 * 60_000).unref();
const app = createApp({
  host: HOST,
  port: PORT,
  token: ensureToken(),
  store,
  ponte: new Ponte(),
  allowlist: new Allowlist(ALLOWLIST_FILE),
  dist: pastaDoFront(),
  loadConfig,
  saveConfig,
  contactsFile: join(TOKEN_DIR, `ponte-contatos-${PORT}.json`),
  queueFile: join(TOKEN_DIR, `fila-${PORT}.json`),
  anexosDir: ANEXOS_DIR,
  userSkills: () => readUserSkills(),
  consumo,
  dia,
  userAgents: () => readUserAgents(),
  allowlistFile: ALLOWLIST_FILE,
  // o link claude:// e a janela de pastas são do app desktop no Windows; nos outros sistemas, desligados
  ...(WINDOWS ? { abrirLink, escolherPasta: escolherPastaWindows } : {}),
  mural: new Mural(join(TOKEN_DIR, `mural-${PORT}.json`)),
  versao: VERSAO,
  desligar: () => desligar(),
});

// anexos com mais de 7 dias saem na subida e a cada hora
purgeAttachments(ANEXOS_DIR);
setInterval(() => purgeAttachments(ANEXOS_DIR), 60 * 60_000).unref();

const server = createServer((req, res) => void app.handler(req, res));

store.on('change', () => {
  app.verificarNova();
  app.pushSessions();
});
store.start();
// a graça da ponte expira sozinha e a lista muda sem aviso: confere de tempos em tempos
setInterval(app.tick, 2000).unref();

server.on('error', (err: NodeJS.ErrnoException) => {
  // porta ocupada (outra sala no ar, ou outro programa): sai sem barulho, com código próprio
  console.error(`[sala] não consegui escutar em ${HOST}:${PORT}: ${err.code ?? err.name}`);
  process.exit(err.code === 'EADDRINUSE' ? 3 : 1);
});

server.listen(PORT, HOST, () => {
  console.log(
    `[sala] Sala dos Claudinhos ${VERSAO} em http://${HOST}:${PORT} (${app.visibleSessions().length} com ponte, ` +
      `${store.getSnapshot().length} sessões locais)`,
  );
});

function desligar(): void {
  store.stop();
  app.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, desligar);
