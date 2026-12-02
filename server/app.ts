// O tratador HTTP da sala: API + SSE + front construído + ponte para o mod.
// Separado de index.ts (que só liga as peças e escuta) para dar para testar sem abrir porta.
//
// Regra principal: a sala só mostra as sessões da lista ponte-sessoes.json. Uma conversa da lista
// que o app desligou por estar parada continua na sala (com a ponte desconectada) até voltar.
// Fora da lista, nenhuma rota devolve dado dela (404), e o mod de uma sessão fora da lista leva 403.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync, renameSync, mkdirSync, createReadStream } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import type { AppConfig, ChatMessage, SessionInfo } from '../shared/types.ts';
import { sanitizeConfig } from './config.ts';
import { checkRequest } from './security.ts';
import { Ponte, type QuestionEnd } from './ponte.ts';
import { parseQuestions, validToolUseId } from './pergunta.ts';
import { KEEP_MS, MAX_ANY_BYTES, arquivoDoAnexo, saveAttachment, type Anexo } from './anexos.ts';
import { parseComandos, type Comando } from './comandos.ts';
import type { ConsumoDetalhe, ConsumoResumo, DiaResposta, DiaSessao } from '../shared/types.ts';
import { PRECOS, PRECOS_DATA, PRECOS_FONTE } from '../shared/precos.ts';

/** Consumo de tokens por sessão (server/consumo.ts). */
export interface ConsumoLike {
  resumo(id: string): ConsumoResumo | undefined;
  detalhe(id: string): ConsumoDetalhe | null;
}
/** Os números de hoje por conversa (server/dia.ts). */
export interface DiaLike {
  hoje(): string;
  daSessao(id: string): DiaSessao | null;
}
import { parseAgentes, parseModeloDaSessao, type Agente } from './escolha.ts';
import { parseMedida } from './medida.ts';
import { cicloDosAnexos } from './ciclo.ts';
import { candidatas, chamar, renomear, tirar } from './chamar.ts';
import { comandoTerminal } from './plataforma.ts';
import { acharNova, novoPedido, pastasConhecidas, urlNova, validarPrimeira, validarPasta, fsReal, type EstadoNova, type FsPasta, type PedidoNova } from './nova.ts';
import type { Entry } from './transcript.ts';
import type { Mural } from './mural.ts';

export interface StoreLike {
  getSnapshot(): SessionInfo[];
  getMessages(id: string, agentId?: string): ChatMessage[] | null;
  has(id: string): boolean;
  /** o final do transcript já lido, para ver o que aconteceu com os anexos (opcional nos testes) */
  getEntries?(id: string): Entry[] | null;
  /** quando o transcript foi criado (para achar a conversa nova); opcional nos testes */
  criadaEm?(id: string): number | undefined;
}

export interface AllowlistLike {
  /** id (minúsculo) → nome opcional */
  get(): Map<string, string | undefined>;
  /** esquece o cache depois que a sala escreveu na lista */
  recarregar?(): void;
}

export interface AppDeps {
  host: string;
  port: number;
  token: string;
  store: StoreLike;
  ponte: Ponte;
  allowlist: AllowlistLike;
  /** pasta do front construído; sem ela, a página responde 503 */
  dist?: string;
  loadConfig: () => AppConfig;
  saveConfig: (cfg: AppConfig) => void;
  /** onde guardar o último contato de cada mod, para sobreviver a um reinício */
  contactsFile?: string;
  /** onde guardar a fila de respostas e as respostas a perguntas, para sobreviver a um reinício */
  queueFile?: string;
  /** pasta dos anexos (fora do repositório); sem ela, anexo dá 503 */
  anexosDir?: string;
  /** skills do usuário lidas do disco, para o seletor enquanto o mod não manda a lista */
  userSkills?: () => Comando[];
  /** consumo de tokens; sem ele, as sessões vão sem `consumo` e /api/consumo responde 503 */
  consumo?: ConsumoLike;
  /** números de hoje (Claude do dia e conquistas); sem ele, /api/dia responde 503 */
  dia?: DiaLike;
  /** agentes do usuário lidos do disco (~/.claude/agents), enquanto o mod não manda a lista */
  userAgents?: () => Agente[];
  /** o arquivo da lista da ponte, para chamar e tirar conversas pela tela; sem ele, essas rotas dão 503 */
  allowlistFile?: string;
  /** abre o link claude://code/new no app (sem shell); sem ele (e sem novaPeloTerminal), "Conversa nova" dá 503 */
  abrirLink?: (url: string) => void | Promise<void>;
  /**
   * sem app desktop para o link (Linux sem quem trate claude://): a conversa nova nasce no terminal,
   * a pessoa roda `claude` na pasta e a sala espera e chama do mesmo jeito
   */
  novaPeloTerminal?: boolean;
  /** abre a janela de pastas do sistema e devolve o caminho escolhido (null = cancelou) */
  escolherPasta?: () => Promise<string | null>;
  /** o sistema do PC da sala (os testes trocam); padrão process.platform */
  plataforma?: NodeJS.Platform;
  /** checagens de pasta (os testes trocam por um disco de mentira) */
  fsPasta?: FsPasta;
  /** relógio (os testes avançam o tempo) */
  agora?: () => number;
  /** mural de recados (bilhetes guardados em disco); sem ele, as rotas do mural dão 503 */
  mural?: Mural;
  /** versão do servidor (GET /api/versao); o plugin compara com a dele */
  versao?: string;
  /** desliga o servidor (POST /api/ponte/desligar, com token); o plugin usa para reiniciar */
  desligar?: () => void;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const SAVE_CONTACTS_EVERY_MS = 10_000;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

class BodyError extends Error {}

async function readJsonBody(req: IncomingMessage, limit = 64 * 1024): Promise<Record<string, unknown>> {
  const text = await new Promise<string>((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new BodyError('corpo grande demais'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw new BodyError('JSON inválido');
  }
}

export function createApp(deps: AppDeps) {
  const { host, port, token, store, ponte, allowlist } = deps;
  const agora = deps.agora ?? Date.now;
  let config = deps.loadConfig();
  const clients = new Set<ServerResponse>();

  if (deps.contactsFile) {
    try {
      ponte.restore(JSON.parse(readFileSync(deps.contactsFile, 'utf8')));
    } catch {
      /* primeira vez, ou arquivo estragado: começa do zero */
    }
  }

  // fila de respostas: recupera do disco e grava a cada mudança (temporário + rename)
  if (deps.queueFile) {
    try {
      ponte.loadState(JSON.parse(readFileSync(deps.queueFile, 'utf8')));
    } catch {
      /* primeira vez, ou arquivo estragado: começa do zero */
    }
  }
  function saveQueue(): void {
    if (!deps.queueFile) return;
    try {
      mkdirSync(dirname(deps.queueFile), { recursive: true, mode: 0o700 });
      const tmp = `${deps.queueFile}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(ponte.saveState()) + '\n', { encoding: 'utf8', mode: 0o600 });
      renameSync(tmp, deps.queueFile);
    } catch (err) {
      // nunca o conteúdo: só o tipo do erro
      console.error('[sala] não gravei a fila:', (err as Error)?.name ?? 'Error');
    }
  }
  ponte.onChange = saveQueue;

  /** Está na lista da ponte (o mod pode estar parado: o app desliga conversas paradas). */
  function bridged(id: string): boolean {
    return allowlist.get().has(id.toLowerCase());
  }

  /** As sessões que a sala pode mostrar, com o nome da lista quando houver. */
  function visibleSessions(): SessionInfo[] {
    const allow = allowlist.get();
    const out: SessionInfo[] = [];
    for (const s of store.getSnapshot()) {
      const id = s.id.toLowerCase();
      if (!allow.has(id)) continue;
      const nome = allow.get(id);
      const consumo = deps.consumo?.resumo(s.id);
      const medida = ponte.medidaOf(id);
      out.push(nome || consumo || medida ? { ...s, ...(nome ? { ponteNome: nome } : {}), ...(consumo ? { consumo } : {}), ...(medida ? { medida } : {}) } : s);
    }
    return out;
  }

  function broadcast(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(payload);
  }

  let lastSessionsJson = '';
  function pushSessions(): void {
    const list = visibleSessions();
    const json = JSON.stringify(list);
    if (json !== lastSessionsJson) {
      lastSessionsJson = json;
      broadcast('sessions', list);
    }
  }

  const ponteSummary = () => ponte.summary(bridged);
  let lastPonteJson = '';
  function pushPonteSummary(): void {
    const s = ponteSummary();
    const json = JSON.stringify(s);
    if (json !== lastPonteJson) {
      lastPonteJson = json;
      broadcast('ponte', s);
    }
  }

  let lastContactsJson = '';
  let lastContactsSave = 0;
  function saveContacts(force = false): void {
    if (!deps.contactsFile) return;
    const now = Date.now();
    if (!force && now - lastContactsSave < SAVE_CONTACTS_EVERY_MS) return;
    const json = JSON.stringify(ponte.contacts());
    if (json === lastContactsJson) return;
    try {
      mkdirSync(dirname(deps.contactsFile), { recursive: true });
      const tmp = deps.contactsFile + '.tmp';
      writeFileSync(tmp, json + '\n', 'utf8');
      renameSync(tmp, deps.contactsFile);
      lastContactsJson = json;
      lastContactsSave = now;
    } catch {
      /* não é essencial */
    }
  }

  // "Conversa nova": um pedido por vez (o novo substitui o anterior), só em memória
  /** o sistema do PC da sala, para as regras de caminho da conversa nova */
  const sistema = deps.plataforma ?? process.platform;
  let pedidoNova: PedidoNova | null = null;

  let resultadoNova: EstadoNova['resultado'];

  function estadoNova(): EstadoNova {
    const p = pedidoNova;
    return {
      ...(p
        ? {
            pedido: {
              pasta: p.pasta,
              ...(p.nome ? { nome: p.nome } : {}),
              pedidoEm: p.pedidoEm,
              expiraEm: p.expiraEm,
              // pelo terminal: o comando que a pessoa roda na pasta (o app não está lá para abrir)
              ...(p.modo === 'terminal' ? { modo: 'terminal' as const, comando: comandoTerminal(p.pasta) } : {}),
            },
          }
        : {}),
      ...(resultadoNova ? { resultado: resultadoNova } : {}),
    };
  }

  /** Procura a sessão que nasceu do pedido; achou, põe na lista. Expirou, descarta. */
  function verificarNova(): void {
    const p = pedidoNova;
    if (!p || !deps.allowlistFile) return;
    const t = agora();
    if (t > p.expiraEm) {
      pedidoNova = null;
      resultadoNova = { tipo: 'expirou', em: t };
      broadcast('ponte-nova', estadoNova());
      return;
    }
    const s = acharNova(p, store.getSnapshot(), allowlist.get(), (id) => store.criadaEm?.(id), sistema);
    if (!s) return;
    const id = s.id.toLowerCase();
    const r = chamar(deps.allowlistFile, id, p.nome, (x) => store.has(x));
    pedidoNova = null;
    if (r.ok) {
      allowlist.recarregar?.();
      resultadoNova = { tipo: 'entrou', id, rotulo: p.nome ?? s.title, em: t };
      pushSessions();
      pushPonteSummary();
    } else {
      resultadoNova = { tipo: 'falhou', erro: r.erro, em: t };
    }
    broadcast('ponte-nova', estadoNova());
  }

  /** Chamado de tempos em tempos: a graça expira e a lista muda sem aviso. */
  function tick(): void {
    verificarNova();
    pushSessions();
    pushPonteSummary();
    saveContacts();
    if (ponte.prune()) saveQueue();
  }

  function serveStatic(pathname: string, res: ServerResponse): void {
    const dist = deps.dist;
    if (!dist || !existsSync(dist)) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('O front ainda não foi construído. Rode "npm start" (constrói e sobe) ou "npm run dev".');
      return;
    }
    let rel: string;
    try {
      rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    } catch {
      res.writeHead(400).end();
      return;
    }
    let file = normalize(join(dist, rel));
    if (!file.startsWith(dist)) {
      res.writeHead(403).end();
      return;
    }
    if (!existsSync(file) || !statSync(file).isFile()) file = join(dist, 'index.html');
    const isIndex = file.endsWith('index.html');
    const headers: Record<string, string> = {
      'content-type': MIME[extname(file)] || 'application/octet-stream',
      'cache-control': isIndex ? 'no-store' : 'public, max-age=31536000, immutable',
      'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin',
    };
    if (isIndex) {
      headers['content-security-policy'] =
        "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
      res.writeHead(200, headers);
      // o token vai só na página servida por nós; outra origem não consegue lê-la (mesma origem + Host checado)
      res.end(readFileSync(file, 'utf8').replace('__SALA_TOKEN__', token));
      return;
    }
    res.writeHead(200, headers);
    res.end(readFileSync(file));
  }

  const notInList = (res: ServerResponse) => send(res, 403, { erro: 'sessão fora da lista da ponte' });
  const notFound = (res: ServerResponse) => send(res, 404, { erro: 'sessão não encontrada' });

  async function handlePonte(path: string, url: URL, req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Mod: apresenta-se
    if (path === '/api/ponte/registrar' && req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      ponte.touch(id);
      pushSessions();
      pushPonteSummary();
      return send(res, 200, { ok: true });
    }
    // Mod: o que há para entregar (consultar também conta como sinal de vida)
    if (path === '/api/ponte/respostas' && req.method === 'GET') {
      const raw = url.searchParams.get('sessionId');
      if (!Ponte.validSessionId(raw)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = raw.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      ponte.touch(id);
      // o mod novo diz se a sessão está no meio de uma vez (para a sala oferecer "Enviar agora")
      const ocupada = url.searchParams.get('ocupada');
      if (ocupada === '1' || ocupada === '0') ponte.setBusy(id, ocupada === '1');
      // e o modelo da sessão e o que a sala fixou (mod com o seletor de modelo)
      ponte.setModel(id, parseModeloDaSessao(url.searchParams.get('modelo'), url.searchParams.get('fixo'), url.searchParams.get('esforcoFixo')));
      pushSessions();
      pushPonteSummary();
      return send(res, 200, { respostas: ponte.pending(id) });
    }
    // Mod: pegou a resposta, mas a sessão está trabalhando e a vez dela ainda não começou
    if (path === '/api/ponte/recebida' && req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const ok = ponte.receive(id, b.id);
      broadcast('ponte-resposta', { sessionId: id });
      return send(res, ok ? 200 : 404, { ok });
    }
    // Mod: entregou
    if (path === '/api/ponte/confirmar' && req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (b.como !== undefined && b.como !== 'vez' && b.como !== 'no-meio') return send(res, 400, { erro: 'como inválido' });
      const ok = ponte.ack(id, b.id, b.como);
      pushPonteSummary();
      broadcast('ponte-resposta', { sessionId: id });
      return send(res, ok ? 200 : 404, { ok });
    }
    // Mod: publica a pergunta com opções que a sessão está esperando
    if (path === '/api/ponte/pergunta' && req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (!validToolUseId(b.toolUseId)) return send(res, 400, { erro: 'toolUseId inválido' });
      const questions = parseQuestions(b.questions);
      if (!questions) return send(res, 400, { erro: 'perguntas fora do formato' });
      ponte.touch(id);
      ponte.openQuestion(id, b.toolUseId, questions);
      pushSessions();
      pushPonteSummary();
      broadcast('ponte-pergunta', { sessionId: id });
      return send(res, 200, { ok: true });
    }
    // Mod: a sala já respondeu? (também é sinal de vida)
    if (path === '/api/ponte/pergunta-resposta' && req.method === 'GET') {
      const raw = url.searchParams.get('sessionId');
      const toolUseId = url.searchParams.get('toolUseId');
      if (!Ponte.validSessionId(raw)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = raw.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (!validToolUseId(toolUseId)) return send(res, 400, { erro: 'toolUseId inválido' });
      ponte.touch(id);
      return send(res, 200, ponte.pollQuestion(id, toolUseId));
    }
    // Mod: a pergunta acabou (pela sala, pelo app, ou foi cancelada)
    if (path === '/api/ponte/pergunta-encerrar' && req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (!validToolUseId(b.toolUseId)) return send(res, 400, { erro: 'toolUseId inválido' });
      const how = b.como;
      if (how !== 'sala' && how !== 'app' && how !== 'cancelada') return send(res, 400, { erro: 'como inválido' });
      const ok = ponte.closeQuestion(id, b.toolUseId, how as QuestionEnd);
      pushPonteSummary();
      broadcast('ponte-pergunta', { sessionId: id });
      return send(res, ok ? 200 : 404, { ok });
    }
    // Sala: responde a pergunta com opções
    if (path === '/api/ponte/responder-pergunta' && req.method === 'POST') {
      const b = await readJsonBody(req, 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store.has(id) || !bridged(id)) return notFound(res);
      const r = ponte.answerQuestion(id, b.toolUseId, b.respostas);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      pushPonteSummary();
      broadcast('ponte-pergunta', { sessionId: id });
      return send(res, 200, { ok: true, status: 'respondida' });
    }
    // Mod: os comandos e skills desta sessão, para o seletor
    if (path === '/api/ponte/comandos' && req.method === 'POST') {
      const b = await readJsonBody(req, 256 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const list = parseComandos(b.comandos);
      if (!list) return send(res, 400, { erro: 'comandos fora do formato' });
      ponte.setCommands(id, list);
      return send(res, 200, { ok: true });
    }
    // Mod: os agentes que a sessão oferece, para o seletor de agente
    if (path === '/api/ponte/agentes' && req.method === 'POST') {
      const b = await readJsonBody(req, 256 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const list = parseAgentes(b.agentes);
      if (!list) return send(res, 400, { erro: 'agentes fora do formato' });
      ponte.setAgents(id, list);
      return send(res, 200, { ok: true });
    }
    // Sala: quem pode cuidar da resposta
    if (path === '/api/ponte/agentes' && req.method === 'GET') {
      const raw = url.searchParams.get('sessionId');
      if (!Ponte.validSessionId(raw) || !bridged(raw)) return notFound(res);
      const fromMod = ponte.agentsOf(raw.toLowerCase());
      if (fromMod) return send(res, 200, { fonte: 'sessao', agentes: fromMod });
      return send(res, 200, { fonte: 'disco', agentes: deps.userAgents?.() ?? [] });
    }
    // Mod: limites do plano (5 h e semanal), contexto e custo
    if (path === '/api/ponte/medida' && req.method === 'POST') {
      const b = await readJsonBody(req, 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: 'sessionId inválido' });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const m = parseMedida(b);
      if (!m) return send(res, 400, { erro: 'medida fora do formato' });
      ponte.touch(id);
      if (ponte.setMedida(id, m)) pushSessions();
      return send(res, 200, { ok: true });
    }
    // Sala: abre ou baixa um anexo já enviado nessa sessão
    if (path === '/api/ponte/anexo-arquivo' && req.method === 'GET') {
      const raw = url.searchParams.get('sessionId');
      const anexoId = url.searchParams.get('id');
      if (!Ponte.validSessionId(raw) || !bridged(raw)) return notFound(res);
      if (!deps.anexosDir) return send(res, 503, { erro: 'anexos desligados' });
      const id = raw.toLowerCase();
      const anexo = ponte.attachmentOf(id, anexoId);
      const f = anexo ? arquivoDoAnexo(deps.anexosDir, id, anexo) : null;
      if (!f) return send(res, 404, { erro: 'anexo não encontrado (ou já apagado)' });
      res.writeHead(200, f.headers);
      const stream = createReadStream(f.caminho);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }
    // Sala: o que dá para rodar nessa sessão
    if (path === '/api/ponte/comandos' && req.method === 'GET') {
      const raw = url.searchParams.get('sessionId');
      if (!Ponte.validSessionId(raw) || !bridged(raw)) return notFound(res);
      const fromMod = ponte.commandsOf(raw.toLowerCase());
      if (fromMod) return send(res, 200, { fonte: 'sessao', comandos: fromMod });
      return send(res, 200, { fonte: 'disco', comandos: deps.userSkills?.() ?? [] });
    }
    // Sala: um anexo (foto ou arquivo), em base64 dentro do JSON
    if (path === '/api/ponte/anexo' && req.method === 'POST') {
      const b = await readJsonBody(req, Math.ceil((MAX_ANY_BYTES * 4) / 3) + 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store.has(id) || !bridged(id)) return notFound(res);
      if (!deps.anexosDir) return send(res, 503, { erro: 'anexos desligados' });
      if (!ponte.canUpload(id)) return send(res, 429, { erro: 'anexos demais esperando resposta nessa sessão' });
      const r = saveAttachment(deps.anexosDir, id, b.nome, b.tipo, b.base64);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      ponte.addUpload(id, r.anexo);
      const { caminho: _c, ...pub } = r.anexo;
      return send(res, 200, pub);
    }
    // Sala: envia uma resposta (com anexos já enviados, pelos ids)
    if (path === '/api/ponte/enviar' && req.method === 'POST') {
      const b = await readJsonBody(req, 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store.has(id) || !bridged(id)) return notFound(res);
      const r = ponte.enqueue(id, b.text, b.anexos ?? [], b.urgente ?? false, b.escolha);
      if (!r.ok) return send(res, 400, { erro: r.erro });
      pushPonteSummary();
      broadcast('ponte-resposta', { sessionId: id });
      return send(res, 200, { id: r.reply.id, status: r.reply.status, ...(r.reply.urgente ? { urgente: true } : {}) });
    }
    // Sala: "Entregar agora" numa resposta que ainda não chegou ao Claude
    if (path === '/api/ponte/urgente' && req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store.has(id) || !bridged(id)) return notFound(res);
      const r = ponte.urge(id, b.id);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      broadcast('ponte-resposta', { sessionId: id });
      return send(res, 200, { id: r.reply.id, status: r.reply.status, urgente: true });
    }
    // Sala: situação da ponte e das respostas de uma sessão
    if (path === '/api/ponte/estado' && req.method === 'GET') {
      const raw = url.searchParams.get('sessionId');
      if (!Ponte.validSessionId(raw)) return send(res, 400, { erro: 'sessionId inválido' });
      if (!bridged(raw)) return notFound(res);
      const id = raw.toLowerCase();
      return send(res, 200, comCiclo(id, ponte.status(id)));
    }
    // Sala: as conversas deste PC que ainda não estão na sala (sem nada do conteúdo delas)
    if (path === '/api/ponte/candidatas' && req.method === 'GET') {
      if (!deps.allowlistFile) return send(res, 503, { erro: 'chamar pela sala está desligado' });
      return send(res, 200, { candidatas: candidatas(store.getSnapshot(), allowlist.get(), Date.now()) });
    }
    // Sala: as pastas de trabalho conhecidas, para a "Conversa nova"
    if (path === '/api/ponte/pastas' && req.method === 'GET') {
      return send(res, 200, { pastas: pastasConhecidas(store.getSnapshot(), sistema) });
    }
    // Sala: o pedido de conversa nova em andamento e o último resultado
    if (path === '/api/ponte/nova' && req.method === 'GET') {
      verificarNova();
      return send(res, 200, estadoNova());
    }
    // Sala: abre uma conversa nova no app, na pasta; a sala chama ela quando aparecer
    if (path === '/api/ponte/nova' && req.method === 'POST') {
      if (!deps.allowlistFile || (!deps.abrirLink && !deps.novaPeloTerminal)) return send(res, 503, { erro: 'conversa nova pela sala está desligada' });
      const b = await readJsonBody(req);
      const v = validarPasta(b.pasta, deps.fsPasta ?? fsReal, sistema);
      if (!v.ok) return send(res, 400, { erro: v.erro });
      const n = novoPedido(v.pasta, b.nome, store.getSnapshot(), agora());
      if (!n.ok) return send(res, 400, { erro: n.erro });
      const primeira = validarPrimeira(b.primeira);
      if (!primeira.ok) return send(res, 400, { erro: primeira.erro });
      if (deps.abrirLink) {
        try {
          await deps.abrirLink(urlNova(v.pasta, primeira.texto));
        } catch (err) {
          console.error('[sala] não abri o app:', (err as Error)?.name ?? 'Error');
          return send(res, 502, { erro: 'não consegui abrir o app do Claude' });
        }
      }
      pedidoNova = deps.abrirLink ? n.pedido : { ...n.pedido, modo: 'terminal' };
      resultadoNova = undefined;
      broadcast('ponte-nova', estadoNova());
      return send(res, 200, estadoNova());
    }
    // Sala: desiste da espera
    // Sala: abre a janela de pastas do sistema neste PC; a pasta escolhida passa pela mesma validação
    if (path === '/api/ponte/escolher-pasta' && req.method === 'POST') {
      if (!deps.escolherPasta) return send(res, 503, { erro: 'não há janela de pastas neste computador; digite o caminho' });
      await readJsonBody(req);
      let escolhida: string | null;
      try {
        escolhida = await deps.escolherPasta();
      } catch (err) {
        // Linux sem zenity nem kdialog: não é falha, é falta; a pessoa digita o caminho
        if ((err as Error)?.name === 'SemJanelaDePastas')
          return send(res, 503, { erro: 'não há janela de pastas neste computador (instale o zenity ou o kdialog); digite o caminho' });
        return send(res, 502, { erro: 'a janela de pastas não abriu' });
      }
      if (escolhida === null) return send(res, 200, { pasta: null });
      const v = validarPasta(escolhida, deps.fsPasta ?? fsReal, sistema);
      if (!v.ok) return send(res, 400, { erro: v.erro });
      return send(res, 200, { pasta: v.pasta });
    }
    if (path === '/api/ponte/nova-cancelar' && req.method === 'POST') {
      await readJsonBody(req);
      pedidoNova = null;
      resultadoNova = undefined;
      broadcast('ponte-nova', estadoNova());
      return send(res, 200, estadoNova());
    }
    // Sala: chama uma conversa (entra na lista da ponte) ou tira uma da sala
    if ((path === '/api/ponte/chamar' || path === '/api/ponte/tirar' || path === '/api/ponte/renomear') && req.method === 'POST') {
      if (!deps.allowlistFile) return send(res, 503, { erro: 'chamar pela sala está desligado' });
      const b = await readJsonBody(req);
      const r =
        path === '/api/ponte/chamar'
          ? chamar(deps.allowlistFile, b.sessionId, b.nome, (id) => store.has(id))
          : path === '/api/ponte/renomear'
            ? renomear(deps.allowlistFile, b.sessionId, b.nome)
            : tirar(deps.allowlistFile, b.sessionId);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      allowlist.recarregar?.();
      pushSessions();
      pushPonteSummary();
      return send(res, 200, { ok: true, id: r.entry.id, ...(r.entry.nome ? { nome: r.entry.nome } : {}) });
    }
    // Sala: o mural de recados (os bilhetes pregados)
    if (path.startsWith('/api/ponte/mural')) return handleMural(path, req, res);

    // o plugin pede para desligar (reiniciar numa versão nova); token, x-sala e JSON como toda escrita
    if (path === '/api/ponte/desligar' && req.method === 'POST') {
      if (!deps.desligar) return send(res, 503, { erro: 'desligar pela ponte está desligado' });
      send(res, 200, { ok: true });
      setTimeout(() => deps.desligar?.(), 50);
      return;
    }
    return send(res, 404, { erro: 'rota desconhecida' });
  }

  /**
   * Mural de recados. Pregar e tirar mexem só no arquivo do mural. "Entregar para" não envia nada daqui: a
   * tela manda o texto por /api/ponte/enviar (as mesmas checagens do crachá) e depois chama `entregue`, que
   * confere que aquela resposta está mesmo na fila dessa conversa, com o texto do bilhete, antes de marcar.
   */
  async function handleMural(path: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const mural = deps.mural;
    if (!mural) return send(res, 503, { erro: 'mural desligado' });
    if (path === '/api/ponte/mural' && req.method === 'GET') return send(res, 200, { bilhetes: mural.lista() });
    if (path === '/api/ponte/mural/pregar' && req.method === 'POST') {
      const b = await readJsonBody(req, 8 * 1024);
      const r = mural.pregar(b.texto, b.cor);
      if (!r.ok) return send(res, 400, { erro: r.erro });
      broadcast('mural', { bilhetes: mural.lista() });
      return send(res, 200, r.bilhete);
    }
    if (path === '/api/ponte/mural/tirar' && req.method === 'POST') {
      const b = await readJsonBody(req, 8 * 1024);
      if (!mural.tirar(b.id)) return send(res, 404, { erro: 'bilhete não encontrado' });
      broadcast('mural', { bilhetes: mural.lista() });
      return send(res, 200, { ok: true });
    }
    if (path === '/api/ponte/mural/entregue' && req.method === 'POST') {
      const b = await readJsonBody(req, 8 * 1024);
      const bilhete = mural.achar(b.id);
      if (!bilhete) return send(res, 404, { erro: 'bilhete não encontrado' });
      if (bilhete.entregue) return send(res, 409, { erro: 'bilhete já entregue' });
      // a mesma regra do envio: só uma conversa da lista, que a sala conhece
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store.has(id) || !bridged(id)) return notFound(res);
      const resposta = typeof b.replyId === 'string' ? ponte.status(id).respostas.find((r) => r.id === b.replyId) : undefined;
      if (!resposta || resposta.text !== bilhete.texto) return send(res, 409, { erro: 'essa resposta não está na fila dessa conversa' });
      const nome = allowlist.get().get(id) || store.getSnapshot().find((s) => s.id.toLowerCase() === id)?.title || 'claudinho';
      const marcado = mural.marcarEntregue(bilhete.id, { sessionId: id, nome, replyId: resposta.id });
      if (!marcado) return send(res, 409, { erro: 'bilhete já entregue' });
      broadcast('mural', { bilhetes: mural.lista() });
      return send(res, 200, marcado);
    }
    return send(res, 404, { erro: 'rota desconhecida' });
  }

  /**
   * Os anexos de cada resposta com o que aconteceu com eles (enviado, entregue, lido, não lido, e os
   * arquivos produzidos), quando expiram e se já foram apagados. Sem o caminho no disco.
   */
  function comCiclo(sessionId: string, st: ReturnType<Ponte['status']>) {
    const comAnexos = st.respostas.some((r) => r.anexos?.length);
    const entries = comAnexos ? (store.getEntries?.(sessionId) ?? []) : [];
    const now = Date.now();
    return {
      ...st,
      respostas: st.respostas.map((r) => {
        if (!r.anexos?.length) return r;
        const ciclo = cicloDosAnexos(entries, r.anexos, r.status === 'entregue' ? (r.deliveredAt ?? r.createdAt) : undefined);
        return {
          ...r,
          anexos: r.anexos.map((a: Anexo, i) => {
            const { caminho, ...pub } = a;
            const expiraEm = (a.criadoEm ?? r.createdAt) + KEEP_MS;
            return { ...pub, ...ciclo[i]!, expiraEm, ...(expiraEm <= now || !existsSync(caminho) ? { apagado: true } : {}) };
          }),
        };
      }),
    };
  }

  async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url || '/', `http://${host}:${port}`);
      const path = url.pathname;
      const rejected = checkRequest({ method: req.method || 'GET', path, headers: req.headers }, port, token);
      if (rejected) return send(res, rejected.status, { erro: rejected.erro });
      res.setHeader('x-content-type-options', 'nosniff');

      if (path.startsWith('/api/ponte/')) return await handlePonte(path, url, req, res);

      // quem está no ar e o que funciona neste PC (sem token: só a versão, nada de conversa)
      if (path === '/api/versao' && req.method === 'GET') {
        return send(res, 200, {
          nome: 'sala-dos-claudinhos',
          versao: deps.versao ?? '0.0.0',
          plataforma: deps.plataforma ?? process.platform,
          conversaNova: !!(deps.allowlistFile && deps.abrirLink),
          // 'app', 'terminal' (sem app desktop: a pessoa roda claude na pasta) ou 'desligada'
          modoNova: !deps.allowlistFile ? 'desligada' : deps.abrirLink ? 'app' : deps.novaPeloTerminal ? 'terminal' : 'desligada',
          escolherPasta: !!deps.escolherPasta,
        });
      }

      if (path === '/api/sessions' && req.method === 'GET') return send(res, 200, visibleSessions());

      if (path === '/api/config' && req.method === 'GET') return send(res, 200, config);
      if (path === '/api/config' && req.method === 'PUT') {
        config = sanitizeConfig(await readJsonBody(req));
        deps.saveConfig(config);
        broadcast('config', config);
        return send(res, 200, config);
      }

      // consumo de tokens: de uma sessão com ponte, ou de todas as que a sala mostra
      if (path === '/api/consumo' && req.method === 'GET') {
        if (!deps.consumo) return send(res, 503, { erro: 'consumo desligado' });
        const precos = { data: PRECOS_DATA, fonte: PRECOS_FONTE, estimativa: true, tabela: PRECOS };
        const raw = url.searchParams.get('sessionId');
        if (raw !== null) {
          if (!Ponte.validSessionId(raw)) return notFound(res);
          const id = raw.toLowerCase();
          if (!store.has(id) || !bridged(id)) return notFound(res);
          const d = deps.consumo.detalhe(id);
          if (!d) return notFound(res);
          return send(res, 200, { sessoes: [d], precos });
        }
        const sessoes: ConsumoDetalhe[] = [];
        for (const s of visibleSessions()) {
          const d = deps.consumo.detalhe(s.id);
          if (d) sessoes.push(d);
        }
        return send(res, 200, { sessoes, precos });
      }

      // números de hoje das conversas que a sala mostra (só números, nada de conteúdo)
      if (path === '/api/dia' && req.method === 'GET') {
        if (!deps.dia) return send(res, 503, { erro: 'números do dia desligados' });
        const sessoes: DiaSessao[] = [];
        for (const s of visibleSessions()) {
          const d = deps.dia.daSessao(s.id);
          if (d) sessoes.push(d);
        }
        const body: DiaResposta = { dia: deps.dia.hoje(), sessoes };
        return send(res, 200, body);
      }

      const m = path.match(/^\/api\/sessions\/([0-9a-f-]{36})\/messages$/i);
      if (m && req.method === 'GET') {
        if (!bridged(m[1])) return notFound(res);
        const msgs = store.getMessages(m[1].toLowerCase(), url.searchParams.get('agent') || undefined);
        if (!msgs) return send(res, 404, { erro: 'sessão ou subagente não encontrado' });
        return send(res, 200, msgs);
      }

      if (path === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(`retry: 2000\nevent: sessions\ndata: ${JSON.stringify(visibleSessions())}\n\n`);
        res.write(`event: ponte\ndata: ${JSON.stringify(ponteSummary())}\n\n`);
        clients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
        req.on('close', () => {
          clearInterval(ping);
          clients.delete(res);
        });
        return;
      }

      if (path.startsWith('/api/')) return send(res, 404, { erro: 'rota desconhecida' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { erro: 'método não permitido' });
      serveStatic(path, res);
    } catch (err) {
      if (err instanceof BodyError) {
        if (!res.headersSent) send(res, 400, { erro: err.message });
        return;
      }
      // Nunca registra conteúdo; só o tipo do erro.
      console.error('[sala] erro na requisição:', (err as Error)?.name ?? 'Error');
      if (!res.headersSent) send(res, 500, { erro: 'falha interna' });
      else res.end();
    }
  }

  function close(): void {
    saveContacts(true);
    for (const c of clients) c.end();
  }

  return { handler, tick, pushSessions, visibleSessions, verificarNova, close, clientCount: () => clients.size };
}
