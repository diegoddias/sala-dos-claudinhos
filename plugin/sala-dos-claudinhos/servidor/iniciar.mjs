// Sala dos Claudinhos 0.2.0: gerado por npm run plugin a partir do código. Não edite aqui.

// server/iniciar.ts
import { spawn, execFile } from "node:child_process";
import { closeSync, copyFileSync, existsSync, mkdirSync as mkdirSync2, openSync, readFileSync as readFileSync2, statSync, unlinkSync, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join3 } from "node:path";
import { fileURLToPath } from "node:url";

// server/token.ts
import { homedir } from "node:os";
import { join } from "node:path";
var TOKEN_DIR = process.env.SALA_HOME || join(homedir(), ".sala-dos-claudinhos");
var TOKEN_FILE = join(TOKEN_DIR, "token");

// server/allowlist.ts
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";

// shared/ponte-lista.ts
var MAX_NOME = 40;
var PERIODOS_CANDIDATAS = [
  { id: "24h", rotulo: "24 horas", ms: 24 * 36e5 },
  { id: "3d", rotulo: "3 dias", ms: 3 * 24 * 36e5 },
  { id: "7d", rotulo: "7 dias", ms: 7 * 24 * 36e5 },
  { id: "15d", rotulo: "15 dias", ms: 15 * 24 * 36e5 },
  { id: "30d", rotulo: "30 dias", ms: 30 * 24 * 36e5 },
  { id: "todo", rotulo: "Todo o per\xEDodo", ms: null }
];
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
function validarNome(v) {
  if (v === void 0 || v === null) return { ok: true };
  if (typeof v !== "string") return { ok: false, erro: "nome inv\xE1lido" };
  if (CONTROLE.test(v)) return { ok: false, erro: "nome com caractere de controle" };
  const nome = v.trim();
  if (nome.length > MAX_NOME) return { ok: false, erro: `nome com mais de ${MAX_NOME} caracteres` };
  return nome ? { ok: true, nome } : { ok: true };
}

// server/allowlist.ts
var ALLOWLIST_FILE = join2(TOKEN_DIR, "ponte-sessoes.json");
function parseAllowlist(text) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const list = v.sessoes;
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const o = item;
    if (typeof o.id !== "string" || !UUID.test(o.id)) return null;
    if (o.nome !== void 0 && typeof o.nome !== "string") return null;
    const id = o.id.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const nome = typeof o.nome === "string" ? o.nome.trim().slice(0, MAX_NOME) : "";
    out.push(nome ? { id, nome } : { id });
  }
  return out;
}
function readAllowlist(file = ALLOWLIST_FILE) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  return parseAllowlist(text);
}
function writeAllowlist(entries, file = ALLOWLIST_FILE) {
  mkdirSync(dirname(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.tmp`;
  const body = { sessoes: entries.map((e) => e.nome ? { id: e.id, nome: e.nome } : { id: e.id }) };
  writeFileSync(tmp, JSON.stringify(body, null, 2) + "\n", { encoding: "utf8", mode: 384 });
  renameSync(tmp, file);
}

// server/versao.ts
var VERSAO = true ? "0.2.0" : doPackageJson();
function compararVersoes(a, b) {
  const pa = a.split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

// server/iniciar.ts
var PORTA_PADRAO = 4777;
var ATALHO_SEMPRE = "Sala dos Claudinhos (plugin).lnk";
var WINDOWS = process.platform === "win32";
function urlDaSala(porta) {
  return `http://localhost:${porta}`;
}
function lerArgs(argv) {
  let acao = "subir";
  let porta = Number(process.env.SALA_PORT) || PORTA_PADRAO;
  let sessao;
  let nome;
  let json2 = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json2 = true;
    else if (a === "--porta") porta = Number(argv[++i]);
    else if (a === "--sessao") sessao = argv[++i];
    else if (a === "--nome") nome = argv[++i];
    else if (!a.startsWith("--")) acao = a;
  }
  if (!Number.isInteger(porta) || porta < 1024 || porta > 65535) return { acao, porta: PORTA_PADRAO, json: json2, erro: "porta inv\xE1lida (use 1024 a 65535)" };
  if (sessao !== void 0 && !UUID.test(sessao)) return { acao, porta, json: json2, erro: "id de conversa inv\xE1lido" };
  return { acao, porta, json: json2, ...sessao ? { sessao: sessao.toLowerCase() } : {}, ...nome ? { nome } : {} };
}
async function sondar(porta, timeoutMs = 1500) {
  const base = `http://127.0.0.1:${porta}`;
  let res;
  try {
    res = await fetch(`${base}/api/versao`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return { tipo: "nao-responde" };
  }
  const body = await res.json().catch(() => null);
  return interpretarVersao(res.status, body, async () => {
    try {
      const c = await fetch(`${base}/api/config`, { signal: AbortSignal.timeout(timeoutMs) });
      const cfg = await c.json().catch(() => null);
      return c.ok && !!cfg && typeof cfg.hoursWindow === "number";
    } catch {
      return false;
    }
  });
}
async function interpretarVersao(status, body, temConfig) {
  if (status === 200 && body?.nome === "sala-dos-claudinhos" && typeof body.versao === "string") return { tipo: "sala", versao: body.versao };
  if (status === 404 && body?.erro === "rota desconhecida" && await temConfig()) return { tipo: "sala-antiga" };
  return { tipo: "outro" };
}
var espera = (ms) => new Promise((r) => setTimeout(r, ms));
function mensagemDoEstado(s, porta, subiuAgora = false) {
  const url = urlDaSala(porta);
  if (s.tipo === "sala") {
    if (compararVersoes(s.versao, VERSAO) < 0)
      return {
        ok: true,
        estado: "antiga",
        url,
        versao: VERSAO,
        versaoNoAr: s.versao,
        mensagem: `A sala no ar \xE9 a vers\xE3o ${s.versao}, mais velha que a do plugin (${VERSAO}). Ela funciona; para trocar pela nova: /sala-dos-claudinhos reiniciar
Endere\xE7o: ${url}`
      };
    return { ok: true, estado: subiuAgora ? "subiu" : "no-ar", url, versao: VERSAO, versaoNoAr: s.versao, mensagem: `${subiuAgora ? "A sala subiu" : "A sala est\xE1 no ar"}: ${url}` };
  }
  if (s.tipo === "sala-antiga")
    return {
      ok: true,
      estado: "antiga",
      url,
      versao: VERSAO,
      mensagem: `A sala no ar \xE9 de uma vers\xE3o antiga, de antes do plugin (${VERSAO}). Ela funciona; para trocar pela nova: /sala-dos-claudinhos reiniciar
Endere\xE7o: ${url}`
    };
  if (s.tipo === "outro")
    return {
      ok: false,
      estado: "ocupada",
      mensagem: `A porta ${porta} est\xE1 ocupada por outro programa. Troque a porta da sala nas configura\xE7\xF5es do plugin (/config, sala-dos-claudinhos) e rode /sala-dos-claudinhos de novo.`
    };
  return { ok: false, estado: "desligada", mensagem: `A sala n\xE3o est\xE1 no ar (porta ${porta}).` };
}
function caminhoDoServidor() {
  return fileURLToPath(new URL("./sala.mjs", import.meta.url));
}
function abrirLog() {
  mkdirSync2(TOKEN_DIR, { recursive: true, mode: 448 });
  const log = join3(TOKEN_DIR, "sala.log");
  try {
    if (statSync(log).size > 1024 * 1024) unlinkSync(log);
  } catch {
  }
  return openSync(log, "a");
}
var ARQUIVO_SERVIDOR = join3(TOKEN_DIR, "servidor.json");
function gravarServidor(porta) {
  try {
    mkdirSync2(TOKEN_DIR, { recursive: true, mode: 448 });
    writeFileSync2(ARQUIVO_SERVIDOR, JSON.stringify({ node: process.execPath, servidor: caminhoDoServidor(), porta, versao: VERSAO }, null, 2) + "\n", "utf8");
  } catch {
  }
}
function iniciarServidor(porta) {
  const fd = abrirLog();
  let codigo = null;
  const filho = spawn(process.execPath, [caminhoDoServidor(), "--porta", String(porta)], {
    cwd: TOKEN_DIR,
    detached: true,
    stdio: ["ignore", fd, fd],
    windowsHide: true,
    env: { ...process.env, SALA_PORT: String(porta) }
  });
  filho.on("exit", (c) => codigo = c ?? 1);
  filho.on("error", () => codigo = 1);
  filho.unref();
  closeSync(fd);
  return { saiu: () => codigo };
}
function vigiaInstalada() {
  const atalho = pastaInicializar();
  return !!atalho && existsSync(join3(atalho, ATALHO_SEMPRE));
}
async function subir(porta) {
  const antes = await sondar(porta);
  gravarServidor(porta);
  if (antes.tipo !== "nao-responde") return mensagemDoEstado(antes, porta);
  if (!existsSync(caminhoDoServidor())) return { ok: false, estado: "falhou", mensagem: "O servidor da sala n\xE3o est\xE1 na pasta do plugin. Reinstale o plugin." };
  const filho = iniciarServidor(porta);
  for (let i = 0; i < 50; i++) {
    await espera(300);
    const s = await sondar(porta, 800);
    if (s.tipo !== "nao-responde") return mensagemDoEstado(s, porta, true);
    const c = filho.saiu();
    if (c !== null) {
      if (c === 3) {
        await espera(1e3);
        const s2 = await sondar(porta);
        if (s2.tipo !== "nao-responde") return mensagemDoEstado(s2, porta);
      }
      return { ok: false, estado: "falhou", mensagem: `A sala n\xE3o subiu (c\xF3digo ${c}). Veja o log em ${join3(TOKEN_DIR, "sala.log")}.` };
    }
  }
  return { ok: false, estado: "falhou", mensagem: `A sala n\xE3o respondeu em 15 s. Veja o log em ${join3(TOKEN_DIR, "sala.log")}.` };
}
function rodar(cmd, args, timeoutMs = 2e4) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: timeoutMs, encoding: "utf8" }, (err, stdout) => {
      resolve({ codigo: err ? typeof err.code === "number" ? err.code : 1 : 0, saida: String(stdout ?? "") });
    });
  });
}
function powershell(script, timeoutMs) {
  return rodar("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], timeoutMs);
}
async function encerrarNodeDaPorta(porta) {
  if (!WINDOWS) return false;
  const r = await powershell(
    `$c = Get-NetTCPConnection -LocalPort ${porta} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force; 'ok' } }`
  );
  return r.saida.includes("ok");
}
async function desligarSala(porta, s) {
  if (s.tipo === "sala") {
    let token = "";
    try {
      token = readFileSync2(TOKEN_FILE, "utf8").trim();
    } catch {
      token = "";
    }
    try {
      const r = await fetch(`http://127.0.0.1:${porta}/api/ponte/desligar`, {
        method: "POST",
        headers: { "x-sala": "1", "x-sala-token": token, "content-type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(3e3)
      });
      if (r.ok) return true;
    } catch {
    }
  }
  return encerrarNodeDaPorta(porta);
}
async function reiniciar(porta) {
  const s = await sondar(porta);
  if (s.tipo === "outro") return mensagemDoEstado(s, porta);
  if (s.tipo !== "nao-responde") {
    gravarServidor(porta);
    if (!await desligarSala(porta, s))
      return {
        ok: false,
        estado: "falhou",
        mensagem: `N\xE3o consegui desligar a sala que est\xE1 no ar na porta ${porta}. Feche o programa dela (ou reinicie o computador) e rode /sala-dos-claudinhos de novo.`
      };
    const vigia = vigiaInstalada();
    for (let i = 0; i < (vigia ? 40 : 20); i++) {
      await espera(250);
      const agora = await sondar(porta, 500);
      if (agora.tipo === "nao-responde" && !vigia) break;
      if (vigia && agora.tipo === "sala" && compararVersoes(agora.versao, VERSAO) >= 0) return mensagemDoEstado(agora, porta, true);
    }
  }
  return subir(porta);
}
function entrar(sessao, nome) {
  const v = validarNome(nome);
  if (!v.ok) return { ok: false, mensagem: v.erro };
  const lista = existsSync(ALLOWLIST_FILE) ? readAllowlist() : [];
  if (lista === null) return { ok: false, mensagem: `A lista da ponte (${ALLOWLIST_FILE}) est\xE1 fora do formato; n\xE3o mexi nela.` };
  const atual = lista.find((e) => e.id === sessao);
  const nova = atual ? lista.map((e) => e.id === sessao && v.nome ? { id: e.id, nome: v.nome } : e) : [...lista, v.nome ? { id: sessao, nome: v.nome } : { id: sessao }];
  writeAllowlist(nova);
  return { ok: true };
}
function pastaInicializar() {
  if (!WINDOWS || !process.env.APPDATA) return null;
  return join3(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
}
var ps = (s) => `'${s.replace(/'/g, "''")}'`;
async function sempre(porta) {
  const inicio = pastaInicializar();
  if (!inicio) return { ok: false, estado: "so-windows", mensagem: 'O "sempre no ar" s\xF3 existe no Windows. Neste sistema, rode /sala-dos-claudinhos quando quiser a sala.' };
  const origem = fileURLToPath(new URL("./vigia.ps1", import.meta.url));
  if (!existsSync(origem)) return { ok: false, estado: "falhou", mensagem: "A vigia n\xE3o est\xE1 na pasta do plugin. Reinstale o plugin." };
  mkdirSync2(TOKEN_DIR, { recursive: true, mode: 448 });
  const vigia = join3(TOKEN_DIR, "vigia.ps1");
  copyFileSync(origem, vigia);
  gravarServidor(porta);
  const atalho = join3(inicio, ATALHO_SEMPRE);
  const pwsh = join3(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const args = `-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${vigia}"`;
  const r = await powershell(
    `$s = New-Object -ComObject WScript.Shell; $l = $s.CreateShortcut(${ps(atalho)}); $l.TargetPath = ${ps(pwsh)}; $l.Arguments = ${ps(args)}; $l.WorkingDirectory = ${ps(TOKEN_DIR)}; $l.WindowStyle = 7; $l.Description = ${ps(`Sala dos Claudinhos em ${urlDaSala(porta)}`)}; $l.Save(); 'ok'`
  );
  if (!r.saida.includes("ok")) return { ok: false, estado: "falhou", mensagem: "N\xE3o consegui criar o atalho na pasta Inicializar do Windows." };
  await new Promise((resolve) => {
    const c = spawn("cmd.exe", ["/d", "/c", "start", '""', "/b", pwsh, "-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", vigia], {
      cwd: TOKEN_DIR,
      stdio: "ignore",
      windowsHide: true
    });
    c.on("exit", () => resolve());
    c.on("error", () => resolve());
    setTimeout(resolve, 1e4).unref();
  });
  return {
    ok: true,
    estado: "sempre-ligado",
    url: urlDaSala(porta),
    mensagem: `Pronto: a sala sobe sozinha quando o Windows inicia e volta se cair. Endere\xE7o: ${urlDaSala(porta)}
Para tirar: /sala-dos-claudinhos sempre desligar`
  };
}
async function sempreDesligar() {
  const inicio = pastaInicializar();
  if (!inicio) return { ok: true, estado: "so-windows", mensagem: 'O "sempre no ar" s\xF3 existe no Windows; n\xE3o h\xE1 nada para desligar aqui.' };
  const atalho = join3(inicio, ATALHO_SEMPRE);
  const tinha = existsSync(atalho);
  if (tinha) unlinkSync(atalho);
  const vigia = join3(TOKEN_DIR, "vigia.ps1");
  await powershell(
    `Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like ${ps(`*-File*${vigia}*`)} -and $_.CommandLine -notlike '*Start-Process*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`
  );
  return {
    ok: true,
    estado: "sempre-desligado",
    mensagem: `${tinha ? "Pronto: a sala n\xE3o sobe mais sozinha com o Windows." : 'O "sempre no ar" j\xE1 estava desligado.'} A sala que estiver no ar continua at\xE9 voc\xEA desligar o computador.`
  };
}
async function principal(argv) {
  const a = lerArgs(argv);
  if (a.erro) return { ok: false, estado: "erro", mensagem: a.erro };
  let entrou;
  if (a.sessao) {
    const e = entrar(a.sessao, a.nome);
    if (!e.ok) return { ok: false, estado: "erro", mensagem: e.mensagem ?? "n\xE3o consegui p\xF4r a conversa na sala" };
    entrou = true;
  }
  let r;
  if (a.acao === "subir") r = await subir(a.porta);
  else if (a.acao === "reiniciar") r = await reiniciar(a.porta);
  else if (a.acao === "estado") r = mensagemDoEstado(await sondar(a.porta), a.porta);
  else if (a.acao === "sempre") {
    r = await sempre(a.porta);
    if (r.ok) {
      const s = await subir(a.porta);
      if (!s.ok) r = { ...r, mensagem: `${r.mensagem}
${s.mensagem}` };
    }
  } else if (a.acao === "sempre-desligar") r = await sempreDesligar();
  else r = { ok: false, estado: "erro", mensagem: `a\xE7\xE3o desconhecida: ${a.acao} (use subir, reiniciar, estado, sempre ou sempre-desligar)` };
  if (entrou) r = { ...r, entrou, mensagem: `Esta conversa entrou na Sala dos Claudinhos.
${r.mensagem}` };
  return r;
}

// server/iniciar-cli.ts
var json = process.argv.includes("--json");
var escrever = (r) => process.stdout.write(json ? JSON.stringify(r) + "\n" : r.mensagem + "\n");
principal(process.argv.slice(2)).then(
  (r) => {
    escrever(r);
    process.exitCode = r.ok ? 0 : 1;
  },
  (err) => {
    escrever({ ok: false, estado: "erro", mensagem: `Falha no iniciador: ${err?.message ?? "erro"}` });
    process.exitCode = 1;
  }
);
