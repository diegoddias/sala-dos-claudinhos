// sala-ponte: entrega nesta sessão do Claude Code as respostas escritas na Sala dos Claudinhos.
//
// - Ao iniciar (e a cada recarga do mod) apresenta a sessão ao servidor local da sala.
// - A cada ~2 s pergunta se há respostas na fila; com a sala fechada, espera cada vez mais
//   (até 1 min) e não diz nada: nada de aviso nem erro.
// - Cada resposta entra como prompt (`$.prompt.submit`), uma vez só: o id vai para `$.store`
//   antes do envio. Com a sessão trabalhando, o mod segura a resposta ("aguardando a vez") e envia
//   quando a vez acaba; "entregue" só é confirmado quando a vez aberta por ela começa (`turn.start`).
// - "Entregar agora" (resposta `urgente`) com a sessão trabalhando entra no meio da vez em
//   andamento ($.session.append), lida no próximo passo, sem interromper nada.
// - Só fala com 127.0.0.1 e manda o token de %USERPROFILE%\.sala-dos-claudinhos\token.
// - Só liga nas sessões listadas em %USERPROFILE%\.sala-dos-claudinhos\ponte-sessoes.json
//   ({ "sessoes": [{ "id": "<uuid>", "nome": "..." }] }). Fora da lista, arquivo ausente ou
//   ilegível: o mod não faz nada, nem uma chamada de rede. A lista é relida a cada ~10 s.
// - Pergunta com opções (AskUserQuestion): publica a pergunta na sala e abre o diálogo normal ao
//   mesmo tempo. Quem responder primeiro vence. Se for a sala, o hook devolve a resposta como
//   resultado da ferramenta e o diálogo, que ficou pendente embaixo, é abortado pelo motor.
// - /sala-dos-claudinhos [apelido] põe esta sessão na lista (e /sala-dos-claudinhos sair tira),
//   escrevendo o arquivo da lista direto: funciona com a sala fechada.
// - Uma resposta que começa com /comando de um comando ou skill desta sessão roda como comando
//   ($.command.run). Anexos chegam como caminhos de arquivo no fim do texto, para o Claude ler.
// - Modelo e esforço escolhidos na sala valem só para a vez que a resposta abrir (o hook
//   `turn.step` troca `model` e `effort` de cada pedido dessa vez), ou para a conversa toda se
//   "fixar" (guardado em $.store por sessão, até soltar com "padrão").
// - Agente escolhido na sala: o texto ganha um pedido para o Claude delegar a resposta àquele
//   subagente (ferramenta Agent) e trazer o resultado. Os agentes oferecidos à sessão (hook
//   `agent.offer`) vão para a sala, para o seletor.
// - Medida do plano: limites de 5 h e semanal, contexto e custo (hook `session.measure` e
//   $.session.usage ao se apresentar), mais o contexto de cada subagente tirado do `usage` dos
//   pedidos dele (`turn.step`), publicados em POST /api/ponte/medida.

import type { EngineInterface, Register } from 'claude-code'

const POLL_MS = 2000
const MAX_SKIP = 30 // 30 ciclos de 2 s = 1 min entre tentativas com a sala fechada
const MAX_TEXT = 8000
const DELIVERED_KEY = 'entregues'
const KEEP_DELIVERED = 200
const ID = /^[0-9a-f-]{36}$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOW_TTL_MS = 10_000

type Attachment = { nome: string; caminho: string }
export const MODELOS = ['opus', 'sonnet', 'haiku', 'fable'] as const
export const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
type Modelo = (typeof MODELOS)[number]
type Esforco = (typeof ESFORCOS)[number]
type Reply = {
  id: string
  text: string
  anexos?: Attachment[]
  urgente?: boolean
  /** só para a vez desta resposta; com `fixar`, para a conversa ('padrao' solta) */
  modelo?: Modelo | 'padrao'
  esforco?: Esforco
  fixar?: boolean
  agente?: string
}
/** O que a sala fixou para a conversa, guardado em $.store por sessão. */
export type Fixo = { modelo?: Modelo; esforco?: Esforco }
type Override = { modelo?: Modelo; esforco?: Esforco }

const COMMAND = 'sala-dos-claudinhos'
const MAX_NOME = 40
const MAX_ATTACHMENTS = 5
/** quantos comandos e skills desta sessão a sala recebe para o seletor */
const MAX_COMMANDS = 300

const QUESTION_POLL_MS = 1500
/** falhas seguidas ao consultar a resposta da pergunta antes de ficar só com o diálogo */
const QUESTION_MAX_FAILURES = 3
const MAX_ANSWER_CHARS = 8000

/**
 * Ajustes de quem embute a ponte (o plugin sala-dos-claudinhos): a porta vinda das configurações
 * do plugin e, com `semComando`, o comando /sala-dos-claudinhos fica com quem embute (que chama
 * `entrarOuSair`). Sem chamar isto, a ponte funciona como sempre.
 */
const ajustes = { porta: undefined as string | undefined, semComando: false }
export function configurarPonte(o: { porta?: string; semComando?: boolean }): void {
  ajustes.porta = o.porta !== undefined && /^\d{2,5}$/.test(o.porta) ? o.porta : undefined
  ajustes.semComando = o.semComando === true
}

// Estado do módulo: recomeça a cada recarga; o que precisa durar fica em $.store.
const loop = {
  timer: undefined as { cancel: () => void } | undefined,
  busy: false,
  skip: 0,
  failures: 0,
  registered: false,
  token: undefined as string | undefined,
  allow: undefined as { at: number; ids: Set<string> } | undefined,
  commandName: COMMAND as string,
  /** a vez da sessão principal em andamento (o turnId do `turn.start`); undefined = livre */
  turn: undefined as string | undefined,
  /** uma mensagem entrou no meio da vez e nenhum passo da vez começou depois dela */
  steerUnread: false,
  /** respostas que o servidor já sabe que o mod pegou (aguardando a vez) */
  reported: new Set<string>(),
  /** modelo e esforço da vez em andamento, escolhidos na sala para a resposta que a abriu */
  turnOverride: undefined as (Override & { turnId: string }) | undefined,
  /** agentes oferecidos ao modelo nesta sessão (hook agent.offer) */
  offered: new Map<string, { description: string; source: string }>(),
  agentsDirty: false,
  /** a última medida da sessão principal (session.measure ou $.session.usage) */
  measure: undefined as MainMeasure | undefined,
  /** o modelo que respondeu os últimos pedidos da conversa principal (id da API) */
  mainModel: undefined as string | undefined,
  /** contexto de cada subagente, pelo usage do último pedido dele */
  subs: new Map<string, { used: number; model?: string; at: number }>(),
  subsDirty: false,
  lastMeasurePost: 0,
}

type MainMeasure = {
  context: { tokens?: number; window: number; percent?: number }
  rateLimits: ReadonlyArray<{ kind: string; percentUsed: number; resetsAt?: string }>
  cost?: { usd: number }
}

/** Lê a lista de sessões com ponte. Qualquer coisa fora do formato = null (ponte desligada). */
export function parseAllowlist(text: unknown): Set<string> | null {
  if (typeof text !== 'string') return null
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const list = (v as Record<string, unknown>).sessoes
  if (!Array.isArray(list)) return null
  const ids = new Set<string>()
  for (const item of list) {
    if (!item || typeof item !== 'object') return null
    const id = (item as Record<string, unknown>).id
    if (typeof id !== 'string' || !UUID.test(id)) return null
    ids.add(id.toLowerCase())
  }
  return ids
}

async function allowed($: EngineInterface, file: string, sessionId: string): Promise<boolean> {
  const now = await $.clock.now()
  if (!loop.allow || now - loop.allow.at >= ALLOW_TTL_MS) {
    let ids: Set<string> | null = null
    try {
      ids = parseAllowlist(await $.fs.read(file))
    } catch {
      ids = null
    }
    loop.allow = { at: now, ids: ids ?? new Set() }
  }
  return loop.allow.ids.has(sessionId.toLowerCase())
}

function isAttachment(v: unknown): v is Attachment {
  if (!v || typeof v !== 'object') return false
  const a = v as Record<string, unknown>
  return typeof a.nome === 'string' && a.nome.length > 0 && a.nome.length <= 200 && typeof a.caminho === 'string' && a.caminho.length > 0 && a.caminho.length <= 1000
}

const AGENT_NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,99}$/

export function isReply(v: unknown): v is Reply {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  if (typeof r.id !== 'string' || !ID.test(r.id) || typeof r.text !== 'string' || r.text.length > MAX_TEXT) return false
  if (r.anexos !== undefined && (!Array.isArray(r.anexos) || r.anexos.length > MAX_ATTACHMENTS || !r.anexos.every(isAttachment))) return false
  if (r.modelo !== undefined && r.modelo !== 'padrao' && !MODELOS.includes(r.modelo as Modelo)) return false
  if (r.esforco !== undefined && !ESFORCOS.includes(r.esforco as Esforco)) return false
  if (r.fixar !== undefined && typeof r.fixar !== 'boolean') return false
  if (r.agente !== undefined && (typeof r.agente !== 'string' || !AGENT_NAME.test(r.agente))) return false
  const hasFiles = Array.isArray(r.anexos) && r.anexos.length > 0
  return r.text.trim().length > 0 || hasFiles || r.fixar === true
}

/** O fixado guardado, conferido (qualquer coisa fora do formato = nada fixado). */
export function fixoFrom(stored: unknown): Fixo {
  if (!stored || typeof stored !== 'object') return {}
  const o = stored as Record<string, unknown>
  const out: Fixo = {}
  if (MODELOS.includes(o.modelo as Modelo)) out.modelo = o.modelo as Modelo
  if (ESFORCOS.includes(o.esforco as Esforco)) out.esforco = o.esforco as Esforco
  return out
}

/**
 * O pedido ao modelo com o que a sala escolheu. O esforço só vai para um modelo que o aceita:
 * nunca para o haiku e, sem troca de modelo, só se o pedido já trazia um (o modelo aceita).
 */
export function applyChoice(e: { model: string; effort?: string | number }, o: Override): { model?: string; effort?: Esforco } {
  const out: { model?: string; effort?: Esforco } = {}
  if (o.modelo) out.model = o.modelo
  if (o.esforco) {
    const target = o.modelo ?? e.model
    const takesEffort = o.modelo ? !/haiku/i.test(target) : e.effort !== undefined && !/haiku/i.test(target)
    if (takesEffort) out.effort = o.esforco
  }
  return out
}

/** O pedido para o Claude passar a resposta ao subagente escolhido na sala. */
export function agentNote(agente: string): string {
  return `(Pela Sala: a pessoa pediu que o subagente "${agente}" cuide desta mensagem. Use a ferramenta Agent com subagent_type "${agente}", passe a ele o pedido acima e traga o resultado.)`
}

const fixoKey = (sessionId: string) => `fixo:${sessionId.toLowerCase()}`

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase()

/**
 * Só aceita anexo guardado pelo servidor na pasta desta sessão:
 * <sala>/anexos/<sessionId>/<uuid>-<nome>, sem `..` nem outra pasta no meio.
 */
export function safeAttachments(list: readonly Attachment[] | undefined, salaHome: string, sessionId: string): string[] {
  const dir = norm(`${salaHome}/anexos/${sessionId}/`)
  const out: string[] = []
  for (const a of list ?? []) {
    const p = norm(a.caminho)
    if (!p.startsWith(dir)) continue
    const rest = p.slice(dir.length)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[a-z0-9._ ()-]{1,120}$/.test(rest) || rest.includes('..')) continue
    out.push(a.caminho)
  }
  return out
}

/** `/nome args` no começo da resposta: o comando e o resto. */
export function parseSlash(text: string): { command: string; args: string } | null {
  const m = /^\/([A-Za-z0-9_][A-Za-z0-9_:.-]{0,99})(?:[ \t]+([\s\S]*))?$/.exec(text.trim())
  return m ? { command: m[1]!, args: (m[2] ?? '').trim() } : null
}

/** Uma nota curta para os tipos em que o Read não basta (o Claude escolhe a ferramenta certa). */
export function attachmentHint(path: string): string {
  const ext = (/\.([A-Za-z0-9]+)$/.exec(path)?.[1] ?? '').toLowerCase()
  if (ext === 'docx' || ext === 'xlsx' || ext === 'pptx') return ' (documento Office: use a skill de documento)'
  if (ext === 'mp3' || ext === 'm4a' || ext === 'wav') return ' (áudio: você não ouve; só o arquivo)'
  if (ext === 'mp4' || ext === 'webm') return ' (vídeo: você não assiste; dá para tirar quadros com ffmpeg, se houver)'
  if (ext === 'zip') return ' (zip: liste ou extraia; não execute nada de dentro)'
  if (ext === 'svg') return ' (svg: leia como texto)'
  if (ext === 'heic' || ext === 'bmp') return ' (converta para png antes de ver)'
  return ''
}

export function withAttachments(text: string, paths: readonly string[]): string {
  if (!paths.length) return text
  const list = paths.map(p => `- ${p}${attachmentHint(p)}`).join('\n')
  return `${text.trim() ? `${text.trim()}\n\n` : ''}Anexos enviados pela Sala (abra com a ferramenta Read):\n${list}`
}

async function where($: EngineInterface): Promise<{ base: string; tokenFile: string; allowFile: string; salaHome: string }> {
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
  const salaHome = (await $.env.get('SALA_HOME')) || `${home}/.sala-dos-claudinhos`
  const port = ajustes.porta || (await $.env.get('SALA_PORT')) || '4777'
  return {
    base: `http://127.0.0.1:${/^\d{2,5}$/.test(port) ? port : '4777'}`,
    tokenFile: `${salaHome}/token`,
    allowFile: `${salaHome}/ponte-sessoes.json`,
    salaHome,
  }
}

async function call($: EngineInterface, url: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await $.http.fetch(url, {
    method,
    headers: { 'x-sala': '1', 'x-sala-token': loop.token ?? '', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`status ${res.status}`)
  return JSON.parse(res.text || '{}') as Record<string, unknown>
}

// ---- entrega: na vez seguinte ou no meio da vez ----
//
// Três situações, que o servidor mostra na sala:
// - na fila: o mod ainda não pegou;
// - aguardando a vez: o mod pegou (`/recebida`), mas a sessão está trabalhando e a vez dela não
//   começou. Enquanto a sessão trabalha, o mod SEGURA a resposta (não chama $.prompt.submit), para
//   que "Entregar agora" ainda possa mandá-la no meio da vez sem entregar duas vezes. Quando a vez
//   acaba, o mod envia; a resposta fica "aguardando" até o `turn.start` da vez que ela abriu;
// - entregue (`/confirmar`): a vez começou com ela, ou ela entrou no meio da vez.
//
// "Entregar agora" (`urgente`) com a sessão trabalhando usa $.session.append: uma linha de usuário
// que o modelo lê já no próximo passo da vez em andamento (a documentação: "in a running turn's
// requests from the loop's next top"). Não interrompe nada. Com a sessão livre, é um envio normal.

/** ids já entregues ao motor (submit, comando ou append): a trava de entrega única */
export function handedList(stored: unknown): string[] {
  return Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []
}

/** Enviadas com $.prompt.submit ou $.command.run cuja vez ainda não começou. */
type Waiting = { id: string; probe: string | null; at: number; modelo?: Modelo; esforco?: Esforco }
const WAITING_KEY = 'esperando-vez'
const MAX_WAITING = 20

function waitingList(stored: unknown): Waiting[] {
  if (!Array.isArray(stored)) return []
  return stored.filter(
    (w): w is Waiting =>
      !!w && typeof w === 'object' && typeof (w as Waiting).id === 'string' && ID.test((w as Waiting).id) && typeof (w as Waiting).at === 'number' && ((w as Waiting).probe === null || typeof (w as Waiting).probe === 'string'),
  ).map(w => ({
    id: w.id,
    probe: w.probe,
    at: w.at,
    ...(MODELOS.includes(w.modelo as Modelo) ? { modelo: w.modelo } : {}),
    ...(ESFORCOS.includes(w.esforco as Esforco) ? { esforco: w.esforco } : {}),
  }))
}

const squash = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase()

/** O trecho do texto enviado que a vez que ele abrir vai trazer no `turn.start`. */
export function probeOf(text: string): string {
  return squash(text).slice(0, 120)
}

/**
 * Quais esperas a vez que começou atende: as de texto que aparece no começo da vez. Se nenhuma
 * bater (um comando ou skill vira outro texto), a mais antiga: o mod só envia com a sessão livre,
 * então a próxima vez é a dela.
 */
export function claimTurn(waiting: readonly Waiting[], turnText: string): Waiting[] {
  if (!waiting.length) return []
  const t = squash(turnText)
  const hit = waiting.filter(w => w.probe !== null && w.probe.length > 0 && t.includes(w.probe))
  if (hit.length) return hit
  return [waiting.reduce((a, b) => (b.at < a.at ? b : a))]
}

export const STEER_HEADER = 'Mensagem da pessoa, enviada pela Sala dos Claudinhos enquanto você trabalhava (leve em conta agora, nesta mesma vez):'
export const STEER_NUDGE = 'A pessoa mandou pela Sala dos Claudinhos a mensagem logo acima enquanto você terminava a vez. Leia e responda a ela.'

export function steerText(text: string): string {
  return `${STEER_HEADER}\n\n${text.trim()}`
}

async function confirm($: EngineInterface, base: string, sessionId: string, id: string, como?: 'vez' | 'no-meio'): Promise<void> {
  await call($, `${base}/api/ponte/confirmar`, 'POST', como ? { sessionId, id, como } : { sessionId, id })
}

async function received($: EngineInterface, base: string, sessionId: string, id: string): Promise<void> {
  if (loop.reported.has(id)) return
  await call($, `${base}/api/ponte/recebida`, 'POST', { sessionId, id })
  loop.reported.add(id)
}

async function markHanded($: EngineInterface, id: string): Promise<void> {
  const handed = handedList(await $.store.get(DELIVERED_KEY))
  if (!handed.includes(id)) await $.store.set(DELIVERED_KEY, [...handed.slice(-(KEEP_DELIVERED - 1)), id])
}

async function unmarkHanded($: EngineInterface, id: string): Promise<void> {
  const handed = handedList(await $.store.get(DELIVERED_KEY))
  if (handed.includes(id)) await $.store.set(DELIVERED_KEY, handed.filter(x => x !== id))
  const waiting = waitingList(await $.store.get(WAITING_KEY))
  if (waiting.some(w => w.id === id)) await $.store.set(WAITING_KEY, waiting.filter(w => w.id !== id))
  loop.reported.delete(id)
}

/** A vez da sessão principal está rodando (entre `turn.start` e `turn.complete`). */
const sessionBusy = () => loop.turn !== undefined

/** Modelo e esforço de uma resposta só ('padrao' numa resposta só = não escolher). */
function choiceOf(r: Reply): Override {
  return {
    ...(r.modelo && r.modelo !== 'padrao' ? { modelo: r.modelo } : {}),
    ...(r.esforco ? { esforco: r.esforco } : {}),
  }
}

/** Fixa (ou solta, com 'padrao' e sem esforço) o modelo desta conversa. */
async function pin($: EngineInterface, sessionId: string, r: Reply): Promise<void> {
  const next = choiceOf(r)
  if (!next.modelo && !next.esforco) {
    await $.store.delete(fixoKey(sessionId))
    $.ui.toast('Modelo da conversa de volta ao padrão (pela Sala)')
    return
  }
  await $.store.set(fixoKey(sessionId), next)
  $.ui.toast(`Fixado pela Sala para esta conversa: ${[next.modelo, next.esforco].filter(Boolean).join(', ')}`)
}

async function deliver($: EngineInterface, base: string, salaHome: string, sessionId: string, r: Reply): Promise<void> {
  const handed = handedList(await $.store.get(DELIVERED_KEY))
  if (handed.includes(r.id)) {
    // já foi para o motor: só falta confirmar (ou continua esperando a vez começar)
    const waiting = waitingList(await $.store.get(WAITING_KEY))
    if (waiting.some(w => w.id === r.id)) await received($, base, sessionId, r.id)
    else await confirm($, base, sessionId, r.id)
    return
  }
  // só fixar (ou soltar) o modelo da conversa, sem texto nem anexo: aplica e pronto
  if (r.fixar === true && !r.text.trim() && !(r.anexos ?? []).length) {
    await markHanded($, r.id)
    await pin($, sessionId, r)
    await confirm($, base, sessionId, r.id)
    return
  }
  const paths = safeAttachments(r.anexos, salaHome, sessionId)
  const slash = parseSlash(r.text)
  let known = false
  if (slash) {
    try {
      known = (await $.command.list()).some(c => c.name === slash.command)
    } catch {
      known = false
    }
  }
  // $.prompt.submit recusa texto que começa com "/" (rodaria um comando como se fosse a pessoa):
  // um comando que esta sessão não tem vai como texto, com a origem na frente
  const withFiles = withAttachments(r.text, paths)
  // o agente escolhido vira um pedido no fim (um comando ou skill roda como está)
  const raw = r.agente && !(slash && known) ? `${withFiles.trim()}\n\n${agentNote(r.agente)}` : withFiles
  const text = raw.trimStart().startsWith('/') ? `(pela Sala) ${raw.trim()}` : raw
  const once: Override = r.fixar ? {} : choiceOf(r)

  if (sessionBusy()) {
    // um comando ou skill não entra no meio da vez: espera a vez dele, mesmo com "Entregar agora"
    if (r.urgente === true && !(slash && known)) {
      // marca antes de mandar: se o mod recarregar no meio, não entrega duas vezes
      await markHanded($, r.id)
      let ok = false
      try {
        const res = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: steerText(text) }] } })
        ok = res.deny === undefined
      } catch {
        ok = false
      }
      if (!ok) {
        // recusado (outro plugin, vez que não aceita): volta a esperar a vez, como uma resposta comum
        await unmarkHanded($, r.id)
        await received($, base, sessionId, r.id)
        return
      }
      loop.steerUnread = true
      // modelo e esforço desta resposta valem para o resto da vez em andamento
      if (r.fixar) await pin($, sessionId, r)
      else if ((once.modelo || once.esforco) && loop.turn) loop.turnOverride = { ...once, turnId: loop.turn }
      try {
        await $.session.append({ message: { type: 'system', content: [{ type: 'text', text: 'Mensagem da Sala entregue no meio da vez' }] } })
      } catch {
        /* só um aviso */
      }
      $.ui.toast(paths.length ? `Mensagem e ${paths.length} anexo(s) da Sala entregues agora` : 'Mensagem da Sala entregue agora')
      await confirm($, base, sessionId, r.id, 'no-meio')
      return
    }
    // segura até a vez acabar: assim "Entregar agora" ainda consegue mandar no meio da vez
    await received($, base, sessionId, r.id)
    return
  }

  // sessão livre: um envio normal, que abre uma vez; "entregue" só quando ela começar
  await markHanded($, r.id)
  if (r.fixar) await pin($, sessionId, r)
  const waiting = waitingList(await $.store.get(WAITING_KEY))
  const probe = slash && known ? null : probeOf(text)
  const entry: Waiting = { id: r.id, probe, at: await $.clock.now(), ...once }
  await $.store.set(WAITING_KEY, [...waiting.filter(w => w.id !== r.id).slice(-(MAX_WAITING - 1)), entry])
  const failed = () => {
    // o motor recusou: volta para a fila do mod, que tenta de novo no próximo ciclo
    void unmarkHanded($, r.id).catch(() => undefined)
  }
  const submit = () => $.prompt.submit({ text }).then(() => undefined, failed)
  if (slash && known) {
    // um comando ou skill desta sessão: roda como se tivesse sido digitado; se recusar, vai como texto
    void $.command.run({ command: slash.command, args: withAttachments(slash.args, paths) }).catch(() => submit())
    $.ui.toast(`/${slash.command} pela Sala`)
  } else {
    void submit()
    const extra = [once.modelo ? `modelo ${once.modelo}` : '', r.agente ? `agente ${r.agente}` : ''].filter(Boolean).join(', ')
    $.ui.toast(`${paths.length ? `Resposta e ${paths.length} anexo(s) pela Sala` : 'Resposta enviada pela Sala'}${extra ? ` (${extra})` : ''}`)
  }
  await received($, base, sessionId, r.id)
}

/**
 * A vez principal começou: tira da espera as respostas que ela abriu e devolve os ids e o modelo
 * e esforço escolhidos para ela (a primeira das que escolheram). A confirmação é `confirmTurn`.
 */
async function claimStartedTurn($: EngineInterface, turnText: string): Promise<{ ids: Set<string>; choice: Override }> {
  const waiting = waitingList(await $.store.get(WAITING_KEY))
  const claimed = claimTurn(waiting, turnText)
  if (!claimed.length) return { ids: new Set(), choice: {} }
  const ids = new Set(claimed.map(w => w.id))
  await $.store.set(WAITING_KEY, waiting.filter(w => !ids.has(w.id)))
  const chosen = claimed.find(w => w.modelo || w.esforco)
  return { ids, choice: chosen ? { ...(chosen.modelo ? { modelo: chosen.modelo } : {}), ...(chosen.esforco ? { esforco: chosen.esforco } : {}) } : {} }
}

/** Confirma "entregue" das respostas que abriram a vez. */
async function confirmTurn($: EngineInterface, ids: Set<string>): Promise<void> {
  if (!ids.size) return
  const b = await bridge($)
  if (!b) return // o próximo ciclo confirma (entregue e fora da espera)
  for (const id of ids) {
    loop.reported.delete(id)
    await confirm($, b.base, b.sessionId, id, 'vez').catch(() => undefined)
  }
}

/**
 * A resposta da sala, conferida contra as perguntas: uma resposta de texto por pergunta, nenhuma
 * chave a mais. Qualquer coisa fora disso: null (o mod fica só com o diálogo).
 */
export function checkAnswers(questions: readonly { question: string }[], v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const given = v as Record<string, unknown>
  const keys = Object.keys(given)
  if (keys.length !== questions.length) return null
  const out: Record<string, string> = {}
  let total = 0
  for (const q of questions) {
    const a = given[q.question]
    if (typeof a !== 'string' || !a.trim()) return null
    total += a.length
    out[q.question] = a
  }
  return total <= MAX_ANSWER_CHARS ? out : null
}

/** Endereço e sessão, só se a sessão está na lista e há token; senão undefined (nada de rede). */
async function bridge($: EngineInterface): Promise<{ base: string; sessionId: string } | undefined> {
  try {
    const place = await where($)
    const sessionId = await $.session.id()
    if (!(await allowed($, place.allowFile, sessionId))) return undefined
    if (!loop.token) loop.token = String(await $.fs.read(place.tokenFile)).trim()
    return { base: place.base, sessionId }
  } catch {
    return undefined
  }
}

/**
 * Consulta a resposta da sala até ela chegar, o diálogo acabar (`done`), a sala sumir ou o
 * despacho ser abandonado. Nunca rejeita: undefined quando não há resposta da sala.
 */
async function waitRoom(
  $: EngineInterface,
  url: string,
  questions: readonly { question: string }[],
  done: () => boolean,
  signal: AbortSignal,
): Promise<Record<string, string> | undefined> {
  let failures = 0
  while (!done() && !signal.aborted) {
    try {
      const data = await call($, url, 'GET')
      failures = 0
      if (data.encerrada === true) return undefined
      if (data.answers !== undefined) {
        const answers = checkAnswers(questions, data.answers)
        if (answers) return answers
        return undefined
      }
    } catch {
      if (++failures >= QUESTION_MAX_FAILURES) return undefined
    }
    if (done()) return undefined
    try {
      await $.clock.sleep(QUESTION_POLL_MS, { signal })
    } catch {
      return undefined
    }
  }
  return undefined
}

/** Os comandos e skills desta sessão, para o seletor da sala (nome, descrição e origem). */
async function publishCommands($: EngineInterface, base: string, sessionId: string): Promise<void> {
  try {
    const list = await $.command.list()
    const comandos = list
      .filter(c => c.source !== 'builtin' && c.name !== COMMAND)
      .slice(0, MAX_COMMANDS)
      .map(c => ({ name: c.name, description: (c.description ?? '').slice(0, 200), source: c.source }))
    await call($, `${base}/api/ponte/comandos`, 'POST', { sessionId, comandos })
  } catch {
    /* servidor antigo ou lista indisponível: o seletor fica vazio */
  }
}

/** Os agentes oferecidos ao modelo nesta sessão, para o seletor da sala. */
async function publishAgents($: EngineInterface, base: string, sessionId: string): Promise<void> {
  const agentes = [...loop.offered].slice(0, MAX_AGENTS).map(([name, a]) => ({ name, description: a.description, source: a.source || 'outro' }))
  try {
    await call($, `${base}/api/ponte/agentes`, 'POST', { sessionId, agentes })
    loop.agentsDirty = false
  } catch {
    /* servidor antigo: tenta de novo no próximo ciclo só se mudar */
    loop.agentsDirty = false
  }
}

const SUBS_POST_MS = 10_000
const SUBS_KEEP_MS = 30 * 60_000
const MAX_AGENTS = 200
const MAX_SUBS = 12

/** A medida no formato da sala (shared/types.ts, Medida). */
export function measureBody(
  m: MainMeasure,
  extra: { model?: string; measuredAt: number; agentes?: Array<Record<string, unknown>> },
): Record<string, unknown> {
  return {
    rateLimits: m.rateLimits.slice(0, 6).map(r => ({ kind: r.kind, percentUsed: r.percentUsed, ...(r.resetsAt ? { resetsAt: r.resetsAt } : {}) })),
    context: { used: m.context.tokens ?? null, total: m.context.window, pct: m.context.percent ?? null },
    ...(extra.model ? { model: extra.model } : {}),
    ...(m.cost ? { cost: { usd: m.cost.usd } } : {}),
    measuredAt: extra.measuredAt,
    ...(extra.agentes?.length ? { agentes: extra.agentes } : {}),
  }
}

/**
 * Publica a última medida (limites, contexto, custo) e o contexto dos subagentes da última meia
 * hora. A janela de um subagente só vai quando ele usa o mesmo modelo da conversa principal: o
 * motor não dá a janela de cada um.
 */
async function publishMeasure($: EngineInterface, base: string, sessionId: string): Promise<void> {
  const m = loop.measure
  if (!m || !(m.context.window > 0)) return
  const now = await $.clock.now()
  for (const [id, s] of loop.subs) if (now - s.at > SUBS_KEEP_MS) loop.subs.delete(id)
  let infos: Array<{ id: string; description: string; type: string }> = []
  if (loop.subs.size) {
    try {
      infos = await $.agent.list()
    } catch {
      infos = []
    }
  }
  const agentes = [...loop.subs]
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_SUBS)
    .map(([agentId, s]) => {
      const info = infos.find(i => i.id === agentId)
      const sameModel = s.model !== undefined && s.model === loop.mainModel
      return {
        agentId,
        ...(info?.description ? { descricao: info.description.slice(0, 120) } : {}),
        ...(info?.type ? { tipo: info.type.slice(0, 80) } : {}),
        ...(s.model ? { model: s.model } : {}),
        used: s.used,
        ...(sameModel ? { total: m.context.window } : {}),
        measuredAt: s.at,
      }
    })
  let model = ''
  try {
    model = await $.session.model()
  } catch {
    model = ''
  }
  loop.lastMeasurePost = now
  loop.subsDirty = false
  await call($, `${base}/api/ponte/medida`, 'POST', { sessionId, ...measureBody(m, { model: /^[A-Za-z0-9._:@\[\]-]{1,100}$/.test(model) ? model : undefined, measuredAt: now, agentes }) }).catch(() => undefined)
}

// ---- lista da ponte pelo comando /sala-dos-claudinhos ----

type AllowEntry = { id: string; nome?: string }

/** A lista inteira, com os nomes. Formato igual ao do servidor: qualquer item fora dele = null. */
export function parseAllowEntries(text: string): AllowEntry[] | null {
  if (parseAllowlist(text) === null) return null
  const list = (JSON.parse(text) as { sessoes: Array<Record<string, unknown>> }).sessoes
  const out: AllowEntry[] = []
  const seen = new Set<string>()
  for (const o of list) {
    if (o.nome !== undefined && typeof o.nome !== 'string') return null
    const id = String(o.id).toLowerCase()
    if (seen.has(id)) continue
    seen.add(id)
    const nome = typeof o.nome === 'string' ? o.nome.trim().slice(0, MAX_NOME) : ''
    out.push(nome ? { id, nome } : { id })
  }
  return out
}

export function formatAllowlist(entries: readonly AllowEntry[]): string {
  return JSON.stringify({ sessoes: entries.map(e => (e.nome ? { id: e.id, nome: e.nome } : { id: e.id })) }, null, 2) + '\n'
}

/** Entra ou sai da lista. Lista ilegível: não mexe nela. */
export async function entrarOuSair($: EngineInterface, args: string): Promise<string> {
  return joinOrLeave($, args)
}

async function joinOrLeave($: EngineInterface, args: string): Promise<string> {
  const place = await where($)
  const sessionId = (await $.session.id()).toLowerCase()
  const leaving = /^(sair|remover|desligar)$/i.test(args.trim())
  let entries: AllowEntry[]
  if (await $.fs.exists(place.allowFile)) {
    const parsed = parseAllowEntries(String(await $.fs.read(place.allowFile)))
    if (!parsed) return `A lista da ponte (${place.allowFile}) está fora do formato. Corrija ou apague o arquivo; não mexi nele.`
    entries = parsed
  } else entries = []
  const was = entries.find(e => e.id === sessionId)
  if (leaving) {
    if (!was) return 'Esta conversa não está na Sala dos Claudinhos.'
    await $.fs.write(place.allowFile, formatAllowlist(entries.filter(e => e.id !== sessionId)))
    loop.allow = undefined
    loop.registered = false
    $.ui.toast('Saiu da Sala dos Claudinhos')
    return 'Saiu da Sala dos Claudinhos. A ponte desta conversa desligou.'
  }
  const nome = args.trim().replace(/\s+/g, ' ').slice(0, MAX_NOME)
  const next = was ? entries.map(e => (e.id === sessionId ? (nome ? { id: e.id, nome } : e) : e)) : [...entries, nome ? { id: sessionId, nome } : { id: sessionId }]
  await $.fs.write(place.allowFile, formatAllowlist(next))
  // liga a ponte já: relê a lista e consulta no próximo ciclo
  loop.allow = undefined
  loop.skip = 0
  loop.failures = 0
  loop.registered = false
  const shown = nome || was?.nome
  $.ui.toast(shown ? `Entrou na Sala dos Claudinhos como ${shown}` : 'Entrou na Sala dos Claudinhos')
  return `${was ? 'Já estava' : 'Entrou'} na Sala dos Claudinhos${shown ? ` como ${shown}` : ''}. Para sair: /${COMMAND} sair`
}

async function tick($: EngineInterface): Promise<void> {
  if (loop.busy) return
  if (loop.skip > 0) {
    loop.skip--
    return
  }
  loop.busy = true
  let sessionId: string
  let place: Awaited<ReturnType<typeof where>>
  try {
    place = await where($)
    sessionId = await $.session.id()
    if (!(await allowed($, place.allowFile, sessionId))) {
      // fora da lista: nada de rede; se entrar na lista depois, apresenta-se de novo
      loop.registered = false
      loop.busy = false
      return
    }
  } catch {
    loop.busy = false
    return
  }
  try {
    const { base, tokenFile } = place
    if (!loop.token) loop.token = String(await $.fs.read(tokenFile)).trim()
    if (!loop.registered) {
      await call($, `${base}/api/ponte/registrar`, 'POST', { sessionId, cwd: await $.session.cwd() })
      loop.registered = true
      await publishCommands($, base, sessionId)
      loop.agentsDirty = loop.offered.size > 0
      // a medida de agora, sem esperar o próximo session.measure
      try {
        const u = await $.session.usage()
        loop.measure = { context: u.context, rateLimits: u.rateLimits, ...(u.cost ? { cost: u.cost } : {}) }
      } catch {
        /* sem medida ainda */
      }
      await publishMeasure($, base, sessionId)
    }
    if (loop.agentsDirty) await publishAgents($, base, sessionId)
    if (loop.subsDirty && (await $.clock.now()) - loop.lastMeasurePost >= SUBS_POST_MS) await publishMeasure($, base, sessionId)
    const fixo = fixoFrom(await $.store.get(fixoKey(sessionId)))
    let atual = ''
    try {
      atual = await $.session.model()
    } catch {
      atual = ''
    }
    const q = `sessionId=${encodeURIComponent(sessionId)}&ocupada=${sessionBusy() ? 1 : 0}&modelo=${encodeURIComponent(atual)}&fixo=${fixo.modelo ?? ''}&esforcoFixo=${fixo.esforco ?? ''}`
    const data = await call($, `${base}/api/ponte/respostas?${q}`, 'GET')
    const replies = Array.isArray(data.respostas) ? data.respostas.filter(isReply) : []
    for (const r of replies) await deliver($, base, place.salaHome, sessionId, r)
    loop.failures = 0
  } catch {
    // Sala fechada, token ainda não criado ou recusado: tenta de novo mais tarde, em silêncio.
    loop.failures++
    loop.skip = Math.min(MAX_SKIP, 2 ** Math.min(loop.failures, 5) - 1)
    loop.registered = false
    loop.token = undefined
  } finally {
    loop.busy = false
  }
}

/** Liga a consulta periódica da ponte (no session.start; de novo a cada recarga do mod). */
export function ligarPonte($: EngineInterface): void {
  loop.timer?.cancel()
  loop.allow = undefined
  loop.timer = $.clock.every(POLL_MS, () => {
    void tick($)
  })
}

export const register: Register = on => {
  // A vez da sessão principal: ocupada entre o começo e o fim. Uma vez que começa confirma as
  // respostas que ela abriu ("entregue" só quando o Claude está com a mensagem).
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      loop.turn = e.turnId
      loop.steerUnread = false
      loop.turnOverride = undefined
      try {
        // antes do primeiro passo: o modelo escolhido para esta resposta tem de valer já nele
        const { ids, choice } = await claimStartedTurn($, e.text)
        if (choice.modelo || choice.esforco) loop.turnOverride = { ...choice, turnId: e.turnId }
        void confirmTurn($, ids).catch(() => undefined)
      } catch {
        /* a confirmação fica para o próximo ciclo */
      }
    }
    return next(e)
  })

  // Cada passo da vez lê a conversa de novo: o que entrou no meio da vez antes dele, ele leu.
  // Também é aqui que o modelo e o esforço escolhidos na sala entram (só na conversa principal),
  // e que o contexto de cada subagente é medido (pelo usage do pedido dele).
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      const result = yield* next(e)
      if (result.usage) {
        const used = result.usage.input_tokens + result.usage.cache_read_input_tokens + result.usage.cache_creation_input_tokens
        loop.subs.set(e.agentId, { used, model: result.usage.model, at: await $.clock.now() })
        loop.subsDirty = true
      }
      return result
    }
    loop.steerUnread = false
    let choice: Override = {}
    if (loop.turnOverride && loop.turnOverride.turnId === e.turnId) choice = loop.turnOverride
    else {
      try {
        choice = fixoFrom(await $.store.get(fixoKey(await $.session.id())))
      } catch {
        choice = {}
      }
    }
    const change = applyChoice(e, choice)
    const result = yield* next(change.model || change.effort ? { ...e, ...change } : e)
    if (result.usage?.model) loop.mainModel = result.usage.model
    return result
  })

  // Limites do plano, contexto e custo: o motor mede depois de cada vez e quando um limite anda.
  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    loop.measure = { context: e.context, rateLimits: e.rateLimits, ...(e.cost ? { cost: e.cost } : {}) }
    const b = await bridge($)
    if (b) void publishMeasure($, b.base, b.sessionId).catch(() => undefined)
    return result
  })

  // Os agentes que a sessão oferece ao modelo, para o seletor de agente da sala.
  on('agent.offer', async ($, e, next) => {
    const result = await next(e)
    if (result.isOffered && AGENT_NAME.test(e.agent)) {
      const cur = loop.offered.get(e.agent)
      const description = (e.description ?? '').slice(0, 300)
      if (!cur || cur.description !== description || cur.source !== e.source) {
        loop.offered.set(e.agent, { description, source: String(e.source ?? '').slice(0, 40) })
        loop.agentsDirty = true
      }
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && (loop.turn === undefined || loop.turn === e.turnId)) {
      loop.turn = undefined
      loop.turnOverride = undefined
      if (loop.steerUnread) {
        // a mensagem entrou depois do último passo: ninguém a leu; abre uma vez para ela
        loop.steerUnread = false
        void $.prompt.submit({ text: STEER_NUDGE }).catch(() => undefined)
      }
    }
    return result
  })

  // Pergunta com opções: a sala e o diálogo do app correm juntos; vale a primeira resposta.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    // só as perguntas do próprio Claude; um $.ui.ask de outro mod segue direto para o diálogo
    if (next.origin.plugin !== 'engine' || !e.tool_use_id) return next(e)
    const b = await bridge($)
    if (!b) return next(e)
    const { base, sessionId } = b
    const toolUseId = e.tool_use_id
    try {
      await call($, `${base}/api/ponte/pergunta`, 'POST', { sessionId, toolUseId, questions: e.questions })
    } catch {
      return next(e) // sala fechada, pergunta fora do formato: só o diálogo, como sempre
    }
    try {
      $.ui.notice(toolUseId, 'Também dá para responder pela Sala dos Claudinhos')
    } catch {
      /* só um aviso */
    }
    const end = (como: 'sala' | 'app' | 'cancelada') =>
      call($, `${base}/api/ponte/pergunta-encerrar`, 'POST', { sessionId, toolUseId, como }).catch(() => undefined)

    let settled = false
    const dialog = next(e)
    // se a sala vencer, o diálogo é abortado e esta promessa pode rejeitar sem ninguém olhar
    dialog.catch(() => undefined)
    const asked = `${base}/api/ponte/pergunta-resposta?sessionId=${encodeURIComponent(sessionId)}&toolUseId=${encodeURIComponent(toolUseId)}`
    const room = waitRoom($, asked, e.questions, () => settled, next.signal)

    const first = await Promise.race([
      dialog.then(
        () => 'app' as const,
        () => 'app' as const,
      ),
      room.then(a => (a ? ('sala' as const) : new Promise<never>(() => undefined))),
    ])
    settled = true
    if (first === 'sala') {
      const answers = (await room)!
      void end('sala')
      $.ui.toast('Pergunta respondida pela Sala')
      // devolver sem esperar o `next` pendente aborta o diálogo embaixo
      return { result: { questions: e.questions, answers } }
    }
    try {
      const r = await dialog
      void end(r.deny !== undefined || r.isError ? 'cancelada' : 'app')
      return r
    } catch (err) {
      void end('cancelada')
      throw err
    }
  })

  // <so-no-mod>
  // Embutida no plugin sala-dos-claudinhos (`semComando`), o comando e o session.start ficam com
  // o plugin, que chama `entrarOuSair` e `ligarPonte`: um hook por evento em cada plugin. O
  // npm run plugin tira deste arquivo este trecho, até </so-no-mod> (o validador do Claude Code
  // recusa dois hooks no mesmo evento sem matcher, mesmo atrás de um if).
  if (ajustes.semComando) return

  on('command.run', async ($, e, next) => {
    if (e.command !== COMMAND && e.command !== loop.commandName) return next(e)
    try {
      return { text: await joinOrLeave($, e.args ?? '') }
    } catch {
      return { text: 'Não consegui mexer na lista da ponte. Tente de novo ou use npm run ponte.' }
    }
  })

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    try {
      const r = await $.command.register({
        name: COMMAND,
        description: 'Põe esta conversa na Sala dos Claudinhos (ou "sair" para tirar)',
        argumentHint: '[apelido | sair]',
        immediate: true,
      })
      loop.commandName = r.command
    } catch {
      /* sem o comando, a lista ainda vale pelo npm run ponte */
    }
    ligarPonte($)
    return result
  })
  // </so-no-mod>
}
