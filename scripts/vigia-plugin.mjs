// Vigia do "sempre no ar" do plugin sala-dos-claudinhos (macOS e Linux; no Windows é a vigia.ps1).
// O comando /sala-dos-claudinhos sempre copia este arquivo para ~/.sala-dos-claudinhos/vigia.mjs e
// registra um LaunchAgent (macOS) ou uma unidade do systemd do usuário (Linux) que roda a vigia ao
// entrar no computador e a sobe de novo se ela morrer. A cada volta a vigia lê servidor.json (o
// node, o servidor do plugin e a porta, regravados pelo plugin a cada versão): se a sala caiu, sobe
// de novo em 5 s; se a porta está em uso (a sala no ar), só espera. Log em sala.log, sem conteúdo
// de conversa. Só usa o que vem com o Node.

import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, statSync, truncateSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const log = join(dir, 'sala.log');
const conf = join(dir, 'servidor.json');

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** passa de 1 MB, recomeça (truncar, não apagar: o launchd e o systemd escrevem no mesmo arquivo) */
function aparar() {
  try {
    if (statSync(log).size > 1024 * 1024) truncateSync(log, 0);
  } catch {
    /* ainda não existe */
  }
}

function escreve(msg) {
  aparar();
  const agora = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const quando = `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())} ${p(agora.getHours())}:${p(agora.getMinutes())}:${p(agora.getSeconds())}`;
  try {
    appendFileSync(log, `${quando} vigia: ${msg}\n`, 'utf8');
  } catch {
    /* sem log, segue */
  }
}

/** alguém escuta na porta, em 127.0.0.1? */
function portaEmUso(porta) {
  return new Promise((resolve) => {
    const s = connect({ host: '127.0.0.1', port: porta });
    const fim = (v) => {
      s.destroy();
      resolve(v);
    };
    s.once('connect', () => fim(true));
    s.once('error', () => fim(false));
    s.setTimeout(1500, () => fim(false));
  });
}

function lerConf() {
  try {
    const s = JSON.parse(readFileSync(conf, 'utf8'));
    if (typeof s.node === 'string' && typeof s.servidor === 'string' && Number.isInteger(Number(s.porta))) return s;
  } catch {
    /* sem arquivo ou fora do formato */
  }
  return null;
}

/** sobe a sala e espera ela sair; devolve o código */
function rodarSala(s, porta) {
  return new Promise((resolve) => {
    aparar();
    const fd = openSync(log, 'a');
    const filho = spawn(s.node, [s.servidor, '--porta', String(porta)], {
      cwd: dir,
      stdio: ['ignore', fd, fd],
      env: { ...process.env, SALA_PORT: String(porta), SALA_HOME: dir },
    });
    closeSync(fd);
    filho.once('exit', (c) => resolve(c ?? 1));
    filho.once('error', () => resolve(1));
  });
}

escreve('ligada');
for (;;) {
  const s = lerConf();
  if (!s || !existsSync(s.node) || !existsSync(s.servidor)) {
    // plugin desinstalado ou atualizado sem rodar ainda: espera o plugin regravar servidor.json
    await espera(60_000);
    continue;
  }
  const porta = Number(s.porta);
  if (await portaEmUso(porta)) {
    await espera(30_000);
    continue;
  }
  escreve(`subindo a sala ${s.versao ?? ''} na porta ${porta}`);
  const codigo = await rodarSala(s, porta);
  escreve(`a sala saiu (código ${codigo}); sobe de novo em 5 s`);
  await espera(5_000);
}
