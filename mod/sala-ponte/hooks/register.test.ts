import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'
import { STEER_HEADER, STEER_NUDGE, agentNote, applyChoice, attachmentHint, checkAnswers, claimTurn, fixoFrom, isReply, measureBody, parseAllowlist, parseSlash, probeOf, safeAttachments, steerText, withAttachments } from './register.ts'

const SID = '11111111-1111-4111-8111-111111111111'
const RID = '22222222-2222-4222-8222-222222222222'

type Call = { url: string; method: string; headers: Record<string, string>; body?: string }

const LISTED = JSON.stringify({ sessoes: [{ id: SID, nome: 'teste' }] })

function world(on: On, server: (c: Call) => { status: number; text: string } | 'offline', allowlist: string | null = LISTED) {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { USERPROFILE: 'C:/Users/teste' })
  const calls: Call[] = []
  const submitted: string[] = []
  const toasts: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SID }))
  on('session.cwd', () => ({ value: 'C:/repo' }))
  const reads: string[] = []
  const writes: Array<{ path: string; text: string }> = []
  on('fs.write', (_, e) => {
    writes.push({ path: e.path, text: e.text })
    if (e.path.endsWith('ponte-sessoes.json')) allowlist = e.text
    return { value: undefined }
  })
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('ponte-sessoes.json') ? allowlist !== null : true }))
  on('fs.read', (_, e) => {
    reads.push(e.path)
    if (e.path.endsWith('ponte-sessoes.json')) {
      if (allowlist === null) throw new Error('ENOENT')
      return { value: allowlist }
    }
    return { value: 'a'.repeat(64) + '\n' }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: string }).text ?? e))
    return { value: undefined }
  })
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  const appended: Array<{ type: string; text: string }> = []
  let appendDeny: string | undefined
  on('session.append', async (_, e, next) => {
    if (appendDeny !== undefined) return { deny: appendDeny }
    const r = await next(e)
    const text = e.message.content.map(b => String((b as { text?: string }).text ?? '')).join('')
    appended.push({ type: e.message.type, text })
    return r
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  const steps: Array<{ model: string; effort?: string | number; agentId?: string }> = []
  let stepUsage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number; model: string } | null = null
  on('turn.step', async function* (_, e) {
    steps.push({ model: e.model, ...(e.effort !== undefined ? { effort: e.effort } : {}), ...(e.agentId ? { agentId: e.agentId } : {}) })
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn' as const, usage: stepUsage }
  })
  on('http.fetch', (_, e) => {
    const c: Call = { url: e.url, method: e.init?.method ?? 'GET', headers: { ...(e.init?.headers ?? {}) }, body: e.init?.body }
    calls.push(c)
    const r = server(c)
    if (r === 'offline') throw new Error('ECONNREFUSED')
    return { value: { status: r.status, ok: r.status < 300, headers: {}, text: r.text } }
  })
  const posted = (path: string) => calls.filter(c => c.url.endsWith(path)).map(c => JSON.parse(c.body ?? '{}') as Record<string, unknown>)
  return {
    clock,
    calls,
    submitted,
    toasts,
    reads,
    writes,
    appended,
    posted,
    denyAppend: (reason: string | undefined) => (appendDeny = reason),
    steps,
    setStepUsage: (u: typeof stepUsage) => (stepUsage = u),
    list: () => allowlist,
  }
}

test('entrega a resposta uma vez só, e só confirma "entregue" quando a vez começa com ela', async ($, on) => {
  const w = world(on, (c) => {
    if (c.url.includes('/respostas')) return { status: 200, text: JSON.stringify({ respostas: [{ id: RID, text: 'pode seguir' }] }) }
    return { status: 200, text: '{"ok":true}' }
  })
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['pode seguir'])
  // pegou e mandou, mas a vez ainda não começou: aguardando, nada de "entregue"
  expect(w.posted('/recebida')).toEqual([{ sessionId: SID, id: RID }])
  expect(w.posted('/confirmar')).toEqual([])

  await $.turn.start({ text: 'pode seguir', turnId: 't1' })
  await w.clock.advance(2000)
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['pode seguir'])
  const acks = w.posted('/confirmar')
  expect(acks[0]).toEqual({ sessionId: SID, id: RID, como: 'vez' })
  expect(acks.length).toBeGreaterThanOrEqual(2)
  expect(acks.every(a => a.id === RID)).toBe(true)

  const first = w.calls[0]!
  expect(first.url).toBe('http://127.0.0.1:4777/api/ponte/registrar')
  expect(first.headers['x-sala']).toBe('1')
  expect(first.headers['x-sala-token']).toBe('a'.repeat(64))
  expect(w.calls.every((c) => c.url.startsWith('http://127.0.0.1:4777/'))).toBe(true)
})

test('com a sala fechada fica em silêncio e espaça as tentativas', async ($, on) => {
  const w = world(on, () => 'offline')
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  for (let i = 0; i < 30; i++) await w.clock.advance(2000)
  expect(w.submitted).toEqual([])
  expect(w.toasts).toEqual([])
  // sem espera seriam 30 tentativas em 60 s; com a espera crescente são bem menos
  expect(w.calls.length).toBeLessThan(10)
  expect(w.calls.length).toBeGreaterThan(1)
})

test('ignora resposta fora do formato', async ($, on) => {
  const w = world(on, (c) => {
    if (c.url.includes('/respostas')) {
      return { status: 200, text: JSON.stringify({ respostas: [{ id: 'x', text: 'oi' }, { id: RID, text: 'z'.repeat(9000) }] }) }
    }
    return { status: 200, text: '{"ok":true}' }
  })
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual([])
})

const answers = (c: Call) => {
  if (c.url.includes('/respostas')) return { status: 200, text: '{"respostas":[]}' }
  return { status: 200, text: '{"ok":true}' }
}

test('fora da lista não faz nenhuma chamada de rede', async ($, on) => {
  const other = JSON.stringify({ sessoes: [{ id: RID }] })
  const w = world(on, answers, other)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  for (let i = 0; i < 10; i++) await w.clock.advance(2000)
  expect(w.calls).toEqual([])
  expect(w.reads.length).toBeGreaterThan(0)
  expect(w.reads.every((p) => p.endsWith('ponte-sessoes.json'))).toBe(true)
  // a lista é relida a cada ~10 s, não a cada consulta
  expect(w.reads.length).toBeLessThanOrEqual(3)
})

test('sem o arquivo da lista não faz nenhuma chamada de rede', async ($, on) => {
  const w = world(on, answers, null)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  for (let i = 0; i < 10; i++) await w.clock.advance(2000)
  expect(w.calls).toEqual([])
})

test('lista malformada deixa a ponte desligada', async ($, on) => {
  const w = world(on, answers, `{"sessoes":[{"id":"${SID}"},{"id":42}]}`)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  for (let i = 0; i < 10; i++) await w.clock.advance(2000)
  expect(w.calls).toEqual([])
})

test('parseAllowlist aceita só o formato esperado', async () => {
  expect(parseAllowlist(LISTED)?.has(SID)).toBe(true)
  expect(parseAllowlist('{"sessoes":[]}')?.size).toBe(0)
  for (const bad of ['{nada', '[]', '{}', '{"sessoes":{}}', '{"sessoes":[{"id":"x"}]}', '{"sessoes":[null]}']) {
    expect(parseAllowlist(bad)).toBe(null)
  }
})

test('na lista, apresenta-se e consulta como antes', async ($, on) => {
  const w = world(on, answers)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  await w.clock.advance(2000)
  expect(w.calls.map((c) => c.url.replace(/\?.*$/, ''))).toEqual([
    'http://127.0.0.1:4777/api/ponte/registrar',
    'http://127.0.0.1:4777/api/ponte/respostas',
    'http://127.0.0.1:4777/api/ponte/respostas',
  ])
})

// ---- pergunta com opções (AskUserQuestion) ----

const QUESTIONS = [
  { question: 'Qual biblioteca?', header: 'Lib', multiSelect: false, options: [{ label: 'a', description: '' }, { label: 'b', description: '' }] },
  { question: 'Quais recursos?', header: 'Recursos', multiSelect: true, options: [{ label: 'x', description: '' }, { label: 'y', description: '' }] },
]

/** O diálogo do app: fica aberto até `answer` ou até ser abortado de cima. */
function dialog(on: On) {
  const state = { opened: 0, aborted: false, answer: undefined as undefined | ((answers: Record<string, string>) => void), origin: '' }
  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => {
    state.opened++
    next.signal.addEventListener('abort', () => {
      state.aborted = true
    })
    return new Promise(resolve => {
      state.answer = answers => resolve({ result: { questions: e.questions, answers } })
    })
  })
  return state
}

function questionServer(answerOnPoll: number, answers: unknown = { 'Qual biblioteca?': 'b', 'Quais recursos?': 'x, y, outra coisa' }) {
  const log = { polls: 0, published: [] as unknown[], ended: [] as unknown[] }
  const handler = (c: Call) => {
    if (c.url.includes('/api/ponte/pergunta-resposta')) {
      log.polls++
      return { status: 200, text: JSON.stringify(log.polls >= answerOnPoll ? { answers } : {}) }
    }
    if (c.url.endsWith('/api/ponte/pergunta')) {
      log.published.push(JSON.parse(c.body ?? '{}'))
      return { status: 200, text: '{"ok":true}' }
    }
    if (c.url.endsWith('/api/ponte/pergunta-encerrar')) {
      log.ended.push(JSON.parse(c.body ?? '{}'))
      return { status: 200, text: '{"ok":true}' }
    }
    return { status: 200, text: '{"respostas":[]}' }
  }
  return { log, handler }
}

/** Avança o relógio até a promessa acabar (ou desiste). */
async function until<T>(clock: { advance: (ms: number) => Promise<void> }, p: Promise<T>, steps = 20): Promise<T> {
  let done = false
  void p.then(() => (done = true), () => (done = true))
  for (let i = 0; i < steps && !done; i++) await clock.advance(1500)
  return p
}

test('a sala responde primeiro: devolve a resposta no formato do diálogo e aborta o diálogo', async ($, on) => {
  const srv = questionServer(2)
  const w = world(on, srv.handler)
  const d = dialog(on)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS })
  const r = await until(w.clock, call)
  expect(r.result).toEqual({ questions: QUESTIONS, answers: { 'Qual biblioteca?': 'b', 'Quais recursos?': 'x, y, outra coisa' } })
  expect(d.opened).toBe(1)
  expect(d.aborted).toBe(true)
  const pub = srv.log.published[0] as { sessionId: string; toolUseId: string; questions: unknown }
  expect(pub.sessionId).toBe(SID)
  expect(typeof pub.toolUseId).toBe('string')
  expect(pub.questions).toEqual(QUESTIONS)
  expect(srv.log.ended).toEqual([{ sessionId: SID, toolUseId: pub.toolUseId, como: 'sala' }])
  expect(w.calls.every(c => c.url.startsWith('http://127.0.0.1:4777/'))).toBe(true)
})

test('o app responde primeiro: devolve o resultado do diálogo e para de consultar a sala', async ($, on) => {
  const srv = questionServer(Infinity)
  const w = world(on, srv.handler)
  const d = dialog(on)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS })
  await w.clock.advance(1500)
  await w.clock.advance(1500)
  d.answer!({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'y' })
  const r = await until(w.clock, call)
  expect(r.result).toEqual({ questions: QUESTIONS, answers: { 'Qual biblioteca?': 'a', 'Quais recursos?': 'y' } })
  expect(d.aborted).toBe(false)
  const polls = srv.log.polls
  for (let i = 0; i < 5; i++) await w.clock.advance(1500)
  expect(srv.log.polls).toBe(polls)
  expect((srv.log.ended[0] as { como: string }).como).toBe('app')
})

test('resposta da sala fora do formato é ignorada e fica o diálogo', async ($, on) => {
  const srv = questionServer(1, { 'Qual biblioteca?': 'b' }) // falta uma pergunta
  const w = world(on, srv.handler)
  const d = dialog(on)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS })
  for (let i = 0; i < 3; i++) await w.clock.advance(1500)
  expect(d.aborted).toBe(false)
  d.answer!({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })
  const r = await until(w.clock, call)
  expect((r.result as { answers: unknown }).answers).toEqual({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })
})

test('com a sala fechada a pergunta vai só para o diálogo', async ($, on) => {
  const w = world(on, () => 'offline')
  const d = dialog(on)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS })
  await w.clock.advance(1500)
  d.answer!({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })
  const r = await until(w.clock, call)
  expect((r.result as { answers: unknown }).answers).toEqual({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })
  expect(w.calls.length).toBe(1) // só a tentativa de publicar
})

test('fora da lista a pergunta não sai da sessão', async ($, on) => {
  const srv = questionServer(1)
  const w = world(on, srv.handler, JSON.stringify({ sessoes: [{ id: RID }] }))
  const d = dialog(on)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS })
  await w.clock.advance(1500)
  d.answer!({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })
  await until(w.clock, call)
  expect(w.calls).toEqual([])
})

test('checkAnswers exige uma resposta de texto para cada pergunta e nada mais', async () => {
  expect(checkAnswers(QUESTIONS, { 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })).toEqual({ 'Qual biblioteca?': 'a', 'Quais recursos?': 'x' })
  for (const bad of [null, [], {}, { 'Qual biblioteca?': 'a' }, { 'Qual biblioteca?': 'a', 'Quais recursos?': '' }, { 'Qual biblioteca?': 'a', 'Quais recursos?': 3 }, { 'Qual biblioteca?': 'a', 'Quais recursos?': 'x', extra: 'z' }, { 'Qual biblioteca?': 'a', 'Quais recursos?': 'x'.repeat(9000) }]) {
    expect(checkAnswers(QUESTIONS, bad)).toBe(null)
  }
})

// ---- /sala-dos-claudinhos, comandos pela sala e anexos ----

const HOME = 'C:/Users/teste/.sala-dos-claudinhos'
const OTHER = '33333333-3333-4333-8333-333333333333'
/** o comando como a pessoa digitaria: /sala-dos-claudinhos <args> */
const typed = (args: string) => ({
  command: 'sala-dos-claudinhos',
  args,
  origin: { kind: 'composer' as const },
  presentation: { isFullscreen: false, columns: 80 },
})

test('/sala-dos-claudinhos apelido põe a conversa na lista, mantém as outras e liga a ponte já', async ($, on) => {
  const w = world(on, answers, JSON.stringify({ sessoes: [{ id: OTHER, nome: 'outra' }] }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.calls).toEqual([]) // ainda fora da lista
  const r = await $.command.run(typed('  portal   novo '))
  expect(r.text).toContain('Entrou na Sala dos Claudinhos como portal novo')
  expect(w.toasts.some(t => t.includes('Entrou na Sala dos Claudinhos como portal novo'))).toBe(true)
  expect(JSON.parse(w.list()!)).toEqual({ sessoes: [{ id: OTHER, nome: 'outra' }, { id: SID, nome: 'portal novo' }] })
  await w.clock.advance(2000)
  expect(w.calls[0]?.url).toBe('http://127.0.0.1:4777/api/ponte/registrar')
})

test('/sala-dos-claudinhos sair tira só esta conversa e a ponte desliga', async ($, on) => {
  const w = world(on, answers, JSON.stringify({ sessoes: [{ id: OTHER }, { id: SID, nome: 'eu' }] }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  const before = w.calls.length
  expect(before).toBeGreaterThan(0)
  const r = await $.command.run(typed('sair'))
  expect(r.text).toContain('Saiu')
  expect(JSON.parse(w.list()!)).toEqual({ sessoes: [{ id: OTHER }] })
  for (let i = 0; i < 5; i++) await w.clock.advance(2000)
  expect(w.calls.length).toBe(before)
})

test('sem arquivo, cria a lista; com arquivo malformado, não mexe nele', async ($, on) => {
  const w = world(on, answers, null)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.command.run(typed(''))
  expect(JSON.parse(w.list()!)).toEqual({ sessoes: [{ id: SID }] })
  expect(w.writes[0]!.path.split(String.fromCharCode(92)).join('/')).toBe(`${HOME}/ponte-sessoes.json`)
})

test('lista malformada: o comando avisa e não grava', async ($, on) => {
  const w = world(on, answers, '{"sessoes": [quebrado')
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  const r = await $.command.run(typed('x'))
  expect(r.text).toContain('fora do formato')
  expect(w.writes).toEqual([])
})

function replyServer(respostas: unknown[]) {
  let sent = false
  const posted: unknown[] = []
  const handler = (c: Call) => {
    if (c.url.includes('/respostas')) {
      const r = sent ? [] : respostas
      sent = true
      return { status: 200, text: JSON.stringify({ respostas: r }) }
    }
    if (c.url.endsWith('/comandos')) posted.push(JSON.parse(c.body ?? '{}'))
    return { status: 200, text: '{"ok":true}' }
  }
  return { handler, posted }
}

test('resposta que começa com /skill desta sessão roda como comando; desconhecida vai como texto', async ($, on) => {
  const R2 = '44444444-4444-4444-8444-444444444444'
  const srv = replyServer([
    { id: RID, text: '/revisar o diff de hoje' },
    { id: R2, text: '/naoexiste oi' },
  ])
  const w = world(on, srv.handler)
  const ran: Array<{ command: string; args: string }> = []
  on('command.list', () => ({
    value: [
      { name: 'revisar', description: 'Revisa', source: 'user' },
      { name: 'compact', description: 'x', source: 'builtin' },
    ],
  }))
  on('command.run', (_, e) => {
    ran.push({ command: e.command, args: e.args })
    return { text: 'ok' }
  })
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  for (let i = 0; i < 3; i++) await w.clock.advance(2000)
  expect(ran).toEqual([{ command: 'revisar', args: 'o diff de hoje' }])
  // $.prompt.submit recusa texto com "/" no começo: o desconhecido vai como texto marcado
  expect(w.submitted).toEqual(['(pela Sala) /naoexiste oi'])
  // a sala recebe os comandos e skills desta sessão, sem os embutidos
  expect(srv.posted).toEqual([{ sessionId: SID, comandos: [{ name: 'revisar', description: 'Revisa', source: 'user' }] }])
})

test('anexos: só os da pasta desta sessão entram, como caminhos no fim do texto', async ($, on) => {
  const ok = `${HOME}/anexos/${SID}/55555555-5555-4555-8555-555555555555-foto.png`
  const srv = replyServer([
    {
      id: RID,
      text: 'olha isso',
      anexos: [
        { nome: 'foto.png', caminho: ok },
        { nome: 'fora.txt', caminho: 'C:/Windows/win.ini' },
        { nome: 'outra.txt', caminho: `${HOME}/anexos/${OTHER}/55555555-5555-4555-8555-555555555555-x.txt` },
        { nome: 'sobe.txt', caminho: `${HOME}/anexos/${SID}/../${OTHER}/55555555-5555-4555-8555-555555555555-x.txt` },
      ],
    },
  ])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual([`olha isso\n\nAnexos enviados pela Sala (abra com a ferramenta Read):\n- ${ok}`])
})

test('resposta só com anexo também entra', async ($, on) => {
  const ok = `${HOME}/anexos/${SID}/55555555-5555-4555-8555-555555555555-nota.md`.replace(/\//g, String.fromCharCode(92))
  const w = world(on, replyServer([{ id: RID, text: '', anexos: [{ nome: 'nota.md', caminho: ok }] }]).handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual([`Anexos enviados pela Sala (abra com a ferramenta Read):\n- ${ok}`])
})

test('parseSlash, withAttachments e safeAttachments', async () => {
  expect(parseSlash('/revisar  agora ')).toEqual({ command: 'revisar', args: 'agora' })
  expect(parseSlash('/plugin:skill')).toEqual({ command: 'plugin:skill', args: '' })
  expect(parseSlash('oi /revisar')).toBe(null)
  expect(parseSlash('/ espaço')).toBe(null)
  expect(withAttachments('oi', [])).toBe('oi')
  expect(safeAttachments([{ nome: 'a', caminho: `${HOME}/anexos/${SID}/nao-e-uuid-a.txt` }], HOME, SID)).toEqual([])
})

// ---- "aguardando a vez" e "Entregar agora" ----

const R2 = '66666666-6666-4666-8666-666666666666'

/** Servidor com uma fila que o teste muda; responde ok a todo o resto. */
function queueServer(initial: Array<Record<string, unknown>>) {
  const q = { list: initial }
  const handler = (c: Call) => {
    if (c.url.includes('/respostas')) return { status: 200, text: JSON.stringify({ respostas: q.list }) }
    return { status: 200, text: '{"ok":true}' }
  }
  return { q, handler }
}

type Eng = Engine

async function step($: Eng, turnId: string, index: number) {
  for await (const _ of $.turn.step({ turnId, index, model: 'opus', messageCount: 3 })) {
    /* só consome */
  }
}

const complete = (turnId: string) => ({ answer: '', durationMs: 10, isAborted: false, turnId, reason: 'answer' as const })

test('sessão trabalhando: a resposta comum espera a vez (aguardando) e entra quando a vez acaba', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'depois disso, rode os testes' }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'trabalho da pessoa', turnId: 't1' })
  await w.clock.advance(2000)
  await w.clock.advance(2000)
  // segurou: nada foi para o motor, o servidor sabe que o mod pegou e que a sessão está ocupada
  expect(w.submitted).toEqual([])
  expect(w.appended).toEqual([])
  expect(w.posted('/recebida')).toEqual([{ sessionId: SID, id: RID }])
  expect(w.posted('/confirmar')).toEqual([])
  expect(w.calls.find(c => c.url.includes('/respostas'))!.url).toContain('ocupada=1')

  await $.turn.complete(complete('t1'))
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['depois disso, rode os testes'])
  expect(w.calls.filter(c => c.url.includes('/respostas')).pop()!.url).toContain('ocupada=0')
  expect(w.posted('/confirmar')).toEqual([])
  await $.turn.start({ text: 'depois disso, rode os testes', turnId: 't2' })
  await w.clock.advance(0)
  expect(w.posted('/confirmar')[0]).toEqual({ sessionId: SID, id: RID, como: 'vez' })
})

test('Entregar agora com a sessão trabalhando: entra no meio da vez, sem interromper e uma vez só', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'pare de mexer no CSS', urgente: true }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'trabalho', turnId: 't1' })
  await step($, 't1', 0)
  await w.clock.advance(2000)
  expect(w.appended).toEqual([
    { type: 'user', text: steerText('pare de mexer no CSS') },
    { type: 'system', text: 'Mensagem da Sala entregue no meio da vez' },
  ])
  expect(w.appended[0]!.text.startsWith(STEER_HEADER)).toBe(true)
  expect(w.posted('/confirmar')).toEqual([{ sessionId: SID, id: RID, como: 'no-meio' }])
  expect(w.submitted).toEqual([])

  // o servidor ainda não soube da confirmação e reenvia: não entra de novo
  await w.clock.advance(2000)
  await step($, 't1', 1) // o passo seguinte leu a mensagem
  await $.turn.complete(complete('t1'))
  await w.clock.advance(2000)
  expect(w.appended.filter(a => a.type === 'user').length).toBe(1)
  expect(w.submitted).toEqual([]) // nem como prompt depois da vez, nem o empurrão
})

test('Entregar agora numa resposta que já esperava a vez: entra no meio da vez e não entra de novo depois', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'use a outra API' }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'trabalho', turnId: 't1' })
  await w.clock.advance(2000)
  expect(w.posted('/recebida').length).toBe(1)
  expect(w.appended).toEqual([])

  srv.q.list = [{ id: RID, text: 'use a outra API', urgente: true }]
  await w.clock.advance(2000)
  expect(w.appended.filter(a => a.type === 'user').map(a => a.text)).toEqual([steerText('use a outra API')])
  expect(w.posted('/confirmar')).toEqual([{ sessionId: SID, id: RID, como: 'no-meio' }])

  await step($, 't1', 1)
  await $.turn.complete(complete('t1'))
  for (let i = 0; i < 3; i++) await w.clock.advance(2000)
  expect(w.submitted).toEqual([])
  expect(w.appended.filter(a => a.type === 'user').length).toBe(1)
})

test('mensagem que entrou depois do último passo: ao fim da vez o mod abre uma vez para ela', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'e o README?', urgente: true }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'trabalho', turnId: 't1' })
  await step($, 't1', 0)
  await w.clock.advance(2000)
  expect(w.appended.length).toBe(2)
  await $.turn.complete(complete('t1')) // nenhum passo depois da mensagem
  expect(w.submitted).toEqual([STEER_NUDGE])
})

test('sessão livre: Entregar agora é um envio normal', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'oi', urgente: true }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['oi'])
  expect(w.appended).toEqual([])
})

test('Entregar agora de um /comando desta sessão espera a vez: comando não entra no meio da vez', async ($, on) => {
  const srv = queueServer([{ id: RID, text: '/revisar agora', urgente: true }])
  const w = world(on, srv.handler)
  const ran: string[] = []
  on('command.list', () => ({ value: [{ name: 'revisar', description: 'Revisa', source: 'user' }] }))
  on('command.run', (_, e) => {
    ran.push(e.command)
    return { text: 'ok' }
  })
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'trabalho', turnId: 't1' })
  await w.clock.advance(2000)
  expect(w.appended).toEqual([])
  expect(ran).toEqual([])
  expect(w.posted('/recebida')).toEqual([{ sessionId: SID, id: RID }])
  await $.turn.complete(complete('t1'))
  await w.clock.advance(2000)
  expect(ran).toEqual(['revisar'])
  await $.turn.start({ text: 'texto da skill expandido', turnId: 't2' })
  await w.clock.advance(0)
  expect(w.posted('/confirmar')[0]).toEqual({ sessionId: SID, id: RID, como: 'vez' })
})

test('append recusado: a resposta volta a esperar a vez e entra depois, uma vez só', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'agora', urgente: true }])
  const w = world(on, srv.handler)
  w.denyAppend('política')
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'trabalho', turnId: 't1' })
  await w.clock.advance(2000)
  expect(w.posted('/confirmar')).toEqual([])
  expect(w.posted('/recebida')).toEqual([{ sessionId: SID, id: RID }])
  w.denyAppend(undefined)
  await $.turn.complete(complete('t1'))
  await w.clock.advance(2000)
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['agora'])
})

test('várias na espera: cada vez confirma a sua pelo texto', async ($, on) => {
  const srv = queueServer([
    { id: RID, text: 'primeira' },
    { id: R2, text: 'segunda' },
  ])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['primeira', 'segunda'])
  await $.turn.start({ text: 'segunda', turnId: 't1' })
  await w.clock.advance(0)
  expect(w.posted('/confirmar').map(a => a.id)).toEqual([R2])
})

test('claimTurn e probeOf', async () => {
  const a = { id: RID, probe: probeOf('Olá   mundo\n'), at: 2 }
  const b = { id: R2, probe: null, at: 1 }
  expect(claimTurn([], 'x')).toEqual([])
  expect(claimTurn([a, b], 'olá mundo')).toEqual([a])
  // nada bate (um comando vira outro texto): a mais antiga
  expect(claimTurn([a, b], 'outra coisa')).toEqual([b])
  expect(probeOf('x'.repeat(500)).length).toBe(120)
})

// ---- modelo, esforço e agente escolhidos na sala ----

test('modelo e esforço da sala valem só na vez que a resposta abriu', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'faz isso', modelo: 'sonnet', esforco: 'high' }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['faz isso'])
  srv.q.list = []
  await $.turn.start({ text: 'faz isso', turnId: 't1' })
  await step($, 't1', 0)
  await step($, 't1', 1)
  await $.turn.complete(complete('t1'))
  await $.turn.start({ text: 'outra coisa', turnId: 't2' })
  await step($, 't2', 0)
  expect(w.steps).toEqual([{ model: 'sonnet', effort: 'high' }, { model: 'sonnet', effort: 'high' }, { model: 'opus' }])
})

test('haiku nunca recebe esforço; subagente não troca de modelo', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'rápido', modelo: 'haiku', esforco: 'max' }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  await $.turn.start({ text: 'rápido', turnId: 't1' })
  await step($, 't1', 0)
  for await (const _ of $.turn.step({ turnId: 'ta', index: 0, model: 'opus', messageCount: 1, agentId: 'ag1' })) {
    /* só consome */
  }
  expect(w.steps).toEqual([{ model: 'haiku' }, { model: 'opus', agentId: 'ag1' }])
})

test('fixar para a conversa vale em todas as vezes, sem mandar texto, e "padrão" solta', async ($, on) => {
  const srv = queueServer([{ id: RID, text: '', modelo: 'fable', esforco: 'low', fixar: true }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual([])
  expect(w.posted('/confirmar')).toEqual([{ sessionId: SID, id: RID }])
  srv.q.list = []
  await w.clock.advance(2000)
  expect(w.calls.filter(c => c.url.includes('/respostas')).at(-1)!.url).toContain('fixo=fable&esforcoFixo=low')
  await $.turn.start({ text: 'qualquer', turnId: 't1' })
  await step($, 't1', 0)
  await $.turn.complete(complete('t1'))
  await $.turn.start({ text: 'outra', turnId: 't2' })
  await step($, 't2', 0)
  await $.turn.complete(complete('t2'))
  expect(w.steps).toEqual([{ model: 'fable', effort: 'low' }, { model: 'fable', effort: 'low' }])

  srv.q.list = [{ id: R2, text: '', modelo: 'padrao', fixar: true }]
  await w.clock.advance(2000)
  srv.q.list = []
  await $.turn.start({ text: 'mais', turnId: 't3' })
  await step($, 't3', 0)
  expect(w.steps.at(-1)).toEqual({ model: 'opus' })
  await w.clock.advance(2000)
  expect(w.calls.filter(c => c.url.includes('/respostas')).at(-1)!.url).toContain('fixo=&esforcoFixo=')
})

test('agente escolhido: o texto pede ao Claude para delegar àquele subagente', async ($, on) => {
  const srv = queueServer([{ id: RID, text: 'revise o diff', agente: 'Explore' }])
  const w = world(on, srv.handler)
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  expect(w.submitted).toEqual([`revise o diff\n\n${agentNote('Explore')}`])
  // a vez acha a resposta pelo começo do texto
  await $.turn.start({ text: w.submitted[0]!, turnId: 't1' })
  srv.q.list = []
  await w.clock.advance(2000)
  expect(w.posted('/confirmar')).toEqual([{ sessionId: SID, id: RID, como: 'vez' }])
})

test('agentes oferecidos ao modelo vão para a sala', async ($, on) => {
  const w = world(on, () => ({ status: 200, text: '{"respostas":[]}' }))
  on('agent.offer', () => ({ isOffered: true }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.agent.offer({ agent: 'Explore', description: 'Busca no código', source: 'built-in', provider: { plugin: 'engine', tier: 'core' } })
  await w.clock.advance(2000)
  expect(w.posted('/agentes')).toEqual([{ sessionId: SID, agentes: [{ name: 'Explore', description: 'Busca no código', source: 'built-in' }] }])
  await w.clock.advance(2000)
  expect(w.posted('/agentes').length).toBe(1) // só manda de novo se mudar
})

// ---- medida do plano ----

const USAGE = {
  startedAt: 1,
  context: { tokens: 50_000, window: 200_000, percent: 25 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 12.5, resetsAt: '2026-11-30T18:00:00.000Z' },
    { kind: 'seven_day', percentUsed: 40 },
  ],
  cost: { usd: 1.5 },
}

test('medida: ao se apresentar e a cada session.measure, no formato da sala', async ($, on) => {
  const w = world(on, () => ({ status: 200, text: '{"respostas":[]}' }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  const first = w.posted('/medida')
  expect(first.length).toBe(1)
  expect(first[0]).toMatchObject({
    sessionId: SID,
    rateLimits: USAGE.rateLimits,
    context: { used: 50_000, total: 200_000, pct: 25 },
    model: 'claude-opus-5-5',
    cost: { usd: 1.5 },
  })
  expect(typeof first[0]!.measuredAt).toBe('number')

  await $.session.measure({ context: { window: 200_000, tokens: 90_000, percent: 45 }, rateLimits: [{ kind: 'five_hour', percentUsed: 13 }], changed: ['context', 'rateLimits'] })
  await w.clock.advance(10)
  const second = w.posted('/medida')
  expect(second.length).toBe(2)
  expect(second[1]).toMatchObject({ context: { used: 90_000, total: 200_000, pct: 45 }, rateLimits: [{ kind: 'five_hour', percentUsed: 13 }] })
})

test('medida: o contexto de cada subagente sai do usage dos pedidos dele', async ($, on) => {
  const w = world(on, () => ({ status: 200, text: '{"respostas":[]}' }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.model', () => ({ value: 'opus' }))
  on('agent.list', () => ({ value: [{ id: 'ag1', description: 'Revisar o diff', type: 'Explore', status: 'running' }] }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await w.clock.advance(2000)
  // a conversa principal responde com o modelo X; o subagente também
  w.setStepUsage({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 20_000, model: 'claude-opus-5-5' })
  await $.turn.start({ text: 'x', turnId: 't1' })
  await step($, 't1', 0)
  for await (const _ of $.turn.step({ turnId: 'ta', index: 0, model: 'opus', messageCount: 1, agentId: 'ag1' })) {
    /* só consome */
  }
  await w.clock.advance(12_000)
  const last = w.posted('/medida').at(-1)!
  expect(last.agentes).toEqual([
    { agentId: 'ag1', descricao: 'Revisar o diff', tipo: 'Explore', model: 'claude-opus-5-5', used: 50_010, total: 200_000, measuredAt: expect.any(Number) },
  ])
})

test('fora da lista: nenhuma medida sai da sessão', async ($, on) => {
  const w = world(on, () => ({ status: 200, text: '{"respostas":[]}' }), JSON.stringify({ sessoes: [] }))
  on('session.usage', () => ({ value: USAGE }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  await $.session.measure({ context: { window: 200_000 }, rateLimits: [], changed: ['context'] })
  await w.clock.advance(4000)
  expect(w.calls).toEqual([])
})

test('isReply, applyChoice, fixoFrom, attachmentHint e measureBody', async () => {
  expect(isReply({ id: RID, text: 'x', modelo: 'opus', esforco: 'high', agente: 'plugin:revisor' })).toBe(true)
  expect(isReply({ id: RID, text: '', modelo: 'padrao', fixar: true })).toBe(true)
  expect(isReply({ id: RID, text: '', modelo: 'opus' })).toBe(false)
  expect(isReply({ id: RID, text: 'x', modelo: 'gpt' })).toBe(false)
  expect(isReply({ id: RID, text: 'x', agente: 'a b' })).toBe(false)
  expect(applyChoice({ model: 'opus' }, { esforco: 'high' })).toEqual({}) // o pedido não tinha esforço: o modelo não aceita
  expect(applyChoice({ model: 'opus', effort: 'medium' }, { esforco: 'high' })).toEqual({ effort: 'high' })
  expect(applyChoice({ model: 'opus', effort: 'medium' }, { modelo: 'haiku', esforco: 'high' })).toEqual({ model: 'haiku' })
  expect(fixoFrom({ modelo: 'sonnet', esforco: 'turbo' })).toEqual({ modelo: 'sonnet' })
  expect(fixoFrom('x')).toEqual({})
  expect(attachmentHint('C:/a/b-planilha.xlsx')).toContain('skill de documento')
  expect(attachmentHint('C:/a/b-audio.mp3')).toContain('não ouve')
  expect(attachmentHint('C:/a/b-foto.png')).toBe('')
  expect(withAttachments('oi', ['C:/a/v.mp4'])).toContain('- C:/a/v.mp4 (vídeo: você não assiste')
  expect(measureBody({ context: { window: 1000 }, rateLimits: [] }, { measuredAt: 5 })).toEqual({ rateLimits: [], context: { used: null, total: 1000, pct: null }, measuredAt: 5 })
})
