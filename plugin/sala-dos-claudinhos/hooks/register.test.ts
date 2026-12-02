import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { compararVersoes, lerPedido, lerResultado, portaValida, versaoMaior } from './register.ts'

const SID = '11111111-1111-4111-8111-111111111111'
const RID = '22222222-2222-4222-8222-222222222222'
const HOME = 'C:/Users/colega/.sala-dos-claudinhos'

type Run = { argv: string[]; env?: Record<string, string> }
type Fetch = { url: string; method: string; body?: string }

/**
 * Um PC de mentira: `node` existe ou não, a sala responde ou não (e com qual versão), e o
 * iniciador devolve o JSON pedido. Nenhum processo de verdade roda.
 */
function pc(
  on: On,
  o: {
    node?: 'ok' | 'velho' | 'nenhum' | 'so-no-txt'
    sala?: 'fora' | string
    lista?: string | null
    iniciador?: (argv: string[]) => Record<string, unknown>
    /** o ambiente (padrão: um Windows) */
    env?: Record<string, string>
    /** só este caminho tem um node que responde */
    nodeEm?: string
  } = {},
) {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, o.env ?? { USERPROFILE: 'C:/Users/colega', LOCALAPPDATA: 'C:/Users/colega/AppData/Local' })
  let lista = o.lista === undefined ? null : o.lista
  const runs: Run[] = []
  const tentados: string[] = []
  const fetches: Fetch[] = []
  const toasts: string[] = []
  const submitted: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: SID }))
  on('session.cwd', () => ({ value: 'C:/projeto' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('fs.exists', (_, e) => ({ value: e.path.endsWith('ponte-sessoes.json') ? lista !== null : e.path.endsWith('node.txt') ? o.node === 'so-no-txt' : true }))
  on('fs.read', (_, e) => {
    if (e.path.endsWith('ponte-sessoes.json')) {
      if (lista === null) throw new Error('ENOENT')
      return { value: lista }
    }
    if (e.path.endsWith('node.txt')) return { value: 'D:/ferramentas/node/node.exe\n' }
    if (e.path.endsWith('plugin.json')) return { value: JSON.stringify({ name: 'sala-dos-claudinhos', version: '0.2.0' }) }
    return { value: 'a'.repeat(64) + '\n' }
  })
  on('fs.write', (_, e) => {
    if (e.path.endsWith('ponte-sessoes.json')) lista = e.text
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: string }).text ?? e))
    return { value: undefined }
  })
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('process.run', (_, e) => {
    const argv = [...e.argv]
    runs.push({ argv, ...(e.init?.env ? { env: { ...e.init.env } } : {}) })
    const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (argv[1] === '--version') {
      tentados.push(argv[0]!)
      if (o.nodeEm) {
        if (argv[0] === o.nodeEm) return ok('v24.11.1')
        throw new Error('ENOENT')
      }
      const node = o.node ?? 'ok'
      if (node === 'nenhum') throw new Error('ENOENT')
      if (node === 'velho') return ok('v18.19.0\n')
      if (node === 'so-no-txt' && argv[0] === 'node') throw new Error('ENOENT')
      return ok('v24.11.1\n')
    }
    const r = o.iniciador?.(argv) ?? { ok: true, estado: 'subiu', url: 'http://localhost:4777', mensagem: 'A sala subiu: http://localhost:4777' }
    return ok(`aviso qualquer\n${JSON.stringify(r)}\n`)
  })
  on('http.fetch', (_, e) => {
    fetches.push({ url: e.url, method: e.init?.method ?? 'GET', body: e.init?.body })
    if (e.url.endsWith('/api/versao')) {
      if (!o.sala || o.sala === 'fora') throw new Error('ECONNREFUSED')
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ nome: 'sala-dos-claudinhos', versao: o.sala }) } }
    }
    if (!o.sala || o.sala === 'fora') throw new Error('ECONNREFUSED')
    if (e.url.includes('/respostas')) return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ respostas: [{ id: RID, text: 'oi da sala' }] }) } }
    return { value: { status: 200, ok: true, headers: {}, text: '{"ok":true}' } }
  })
  const iniciados = () => runs.filter(r => r.argv[1]?.replace(/\\/g, '/').endsWith('servidor/iniciar.mjs'))
  return { clock, runs, fetches, toasts, submitted, iniciados, tentados, lista: () => lista }
}

const comando = (args: string) => ({
  command: 'sala-dos-claudinhos',
  args,
  origin: { kind: 'composer' as const },
  presentation: { isFullscreen: false, columns: 80 },
})
const abrir = ($: { session: { start: (e: { cwd: string; surface: 'terminal'; isInteractive: boolean }) => Promise<unknown> } }) =>
  $.session.start({ cwd: 'C:/projeto', surface: 'terminal', isInteractive: true })

test('/sala-dos-claudinhos põe a conversa na lista e sobe a sala pelo iniciador do pacote', async ($, on) => {
  const w = pc(on)
  await abrir($)
  const r = await $.command.run(comando('meu apelido'))
  expect(JSON.parse(w.lista()!)).toEqual({ sessoes: [{ id: SID, nome: 'meu apelido' }] })
  expect(r.text).toContain('Entrou na Sala dos Claudinhos como meu apelido')
  expect(r.text).toContain('A sala subiu: http://localhost:4777')
  const [ini] = w.iniciados()
  expect(ini!.argv[0]).toBe('node')
  expect(ini!.argv.slice(2)).toEqual(['subir', '--porta', '4777', '--json'])
  expect(ini!.env).toEqual({ SALA_PORT: '4777' })
})

test('sem Node: a lista é gravada e o comando explica como instalar', async ($, on) => {
  const w = pc(on, { node: 'nenhum' })
  await abrir($)
  const r = await $.command.run(comando(''))
  expect(JSON.parse(w.lista()!)).toEqual({ sessoes: [{ id: SID }] })
  expect(r.text).toContain('Node.js 22 ou mais novo')
  expect(r.text).toContain('https://nodejs.org')
  expect(w.iniciados()).toEqual([])
})

test('Node velho no PATH: explica a versão mínima', async ($, on) => {
  const w = pc(on, { node: 'velho' })
  await abrir($)
  const r = await $.command.run(comando(''))
  expect(r.text).toContain('v18.19.0')
  expect(w.iniciados()).toEqual([])
})

test('sem node no PATH, usa o caminho gravado em node.txt', async ($, on) => {
  const w = pc(on, { node: 'so-no-txt' })
  await abrir($)
  await $.command.run(comando(''))
  expect(w.iniciados()[0]!.argv[0]).toBe('D:/ferramentas/node/node.exe')
})

test('macOS sem node no PATH: acha o do Homebrew (o app aberto pelo Dock não tem o PATH do terminal)', async ($, on) => {
  const w = pc(on, { env: { HOME: '/Users/colega' }, nodeEm: '/opt/homebrew/bin/node' })
  await abrir($)
  await $.command.run(comando(''))
  expect(w.iniciados()[0]!.argv[0]).toBe('/opt/homebrew/bin/node')
  expect(w.tentados).toEqual(['node', '/Users/colega/.local/node/bin/node', '/opt/homebrew/bin/node'])
})

test('Linux: o node da skill em ~/.local/node, antes dos do sistema', async ($, on) => {
  const w = pc(on, { env: { HOME: '/home/colega' }, nodeEm: '/home/colega/.local/node/bin/node' })
  await abrir($)
  await $.command.run(comando(''))
  expect(w.iniciados()[0]!.argv[0]).toBe('/home/colega/.local/node/bin/node')
})

test('Linux com nvm: o NVM_BIN entra na procura', async ($, on) => {
  const w = pc(on, { env: { HOME: '/home/colega', NVM_BIN: '/home/colega/.nvm/versions/node/v24.11.1/bin' }, nodeEm: '/home/colega/.nvm/versions/node/v24.11.1/bin/node' })
  await abrir($)
  await $.command.run(comando(''))
  expect(w.iniciados()[0]!.argv[0]).toBe('/home/colega/.nvm/versions/node/v24.11.1/bin/node')
})

test('Windows: a procura não passa pelas pastas do macOS e do Linux', async ($, on) => {
  const w = pc(on, { nodeEm: 'C:/Users/colega/AppData/Local/Programs/node/node.exe' })
  await abrir($)
  await $.command.run(comando(''))
  expect(w.tentados).toEqual(['node', 'C:/Users/colega/AppData/Local/Programs/node/node.exe'])
})

test('sem Node: a explicação cobre Windows, macOS e Linux', async ($, on) => {
  pc(on, { node: 'nenhum' })
  await abrir($)
  const r = await $.command.run(comando(''))
  expect(r.text).toContain('%LOCALAPPDATA%')
  expect(r.text).toContain('brew install node')
  expect(r.text).toContain('~/.local/node')
})

test('reiniciar, sempre, sempre desligar e estado vão para o iniciador sem mexer na lista', async ($, on) => {
  const w = pc(on, { iniciador: argv => ({ ok: true, estado: 'x', mensagem: `feito: ${argv[2]}` }) })
  await abrir($)
  expect((await $.command.run(comando('reiniciar'))).text).toBe('feito: reiniciar')
  expect((await $.command.run(comando('sempre'))).text).toBe('feito: sempre')
  expect((await $.command.run(comando('sempre desligar'))).text).toBe('feito: sempre-desligar')
  expect((await $.command.run(comando('estado'))).text).toBe('feito: estado')
  expect(w.lista()).toBe(null)
})

test('sair tira da lista e não sobe nada', async ($, on) => {
  const w = pc(on, { lista: JSON.stringify({ sessoes: [{ id: SID }] }) })
  await abrir($)
  const r = await $.command.run(comando('sair'))
  expect(r.text).toContain('Saiu')
  expect(JSON.parse(w.lista()!)).toEqual({ sessoes: [] })
  expect(w.iniciados()).toEqual([])
})

test('a porta das configurações do plugin vai para o iniciador e para a ponte', { options: { porta: '4801' } }, async ($, on) => {
  const w = pc(on, { lista: JSON.stringify({ sessoes: [{ id: SID }] }), sala: '0.2.0' })
  await abrir($)
  await $.command.run(comando(''))
  expect(w.iniciados()[0]!.argv.slice(2)).toEqual(['subir', '--porta', '4801', '--json'])
  await w.clock.advance(2000)
  expect(w.fetches.some(f => f.url.startsWith('http://127.0.0.1:4801/api/ponte/registrar'))).toBe(true)
})

test('abrindo uma conversa da lista com a sala fora do ar, sobe a sala sozinho', async ($, on) => {
  const w = pc(on, { lista: JSON.stringify({ sessoes: [{ id: SID }] }), sala: 'fora' })
  await abrir($)
  await w.clock.advance(100)
  expect(w.iniciados().map(r => r.argv[2])).toEqual(['subir'])
  expect(w.toasts.some(t => t.includes('Sala dos Claudinhos no ar'))).toBe(true)
})

test('abrindo uma conversa fora da lista, não sobe nada nem chama a rede', async ($, on) => {
  const w = pc(on, { lista: null, sala: 'fora' })
  await abrir($)
  await w.clock.advance(4000)
  expect(w.iniciados()).toEqual([])
  expect(w.fetches).toEqual([])
})

test('sala mais velha no ar: avisa e oferece reiniciar, sem reiniciar sozinho', async ($, on) => {
  const w = pc(on, { lista: JSON.stringify({ sessoes: [{ id: SID }] }), sala: '0.1.0' })
  await abrir($)
  await w.clock.advance(100)
  expect(w.iniciados()).toEqual([])
  expect(w.toasts.some(t => t.includes('/sala-dos-claudinhos reiniciar'))).toBe(true)
})

test('a ponte continua entregando as respostas da sala', async ($, on) => {
  const w = pc(on, { lista: JSON.stringify({ sessoes: [{ id: SID }] }), sala: '0.2.0' })
  await abrir($)
  await w.clock.advance(2000)
  await w.clock.advance(2000)
  expect(w.submitted).toEqual(['oi da sala'])
})

test('lerPedido, lerResultado, portaValida, versaoMaior e compararVersoes', async () => {
  expect(lerPedido('  sempre   desligar ')).toEqual({ acao: 'sempre-desligar', apelido: '' })
  expect(lerPedido('Sair')).toEqual({ acao: 'sair', apelido: '' })
  expect(lerPedido('time   azul')).toEqual({ acao: 'entrar', apelido: 'time azul' })
  expect(lerResultado('lixo\n{"ok":true,"estado":"no-ar","mensagem":"m"}\n')?.estado).toBe('no-ar')
  expect(lerResultado('nada de json')).toBe(null)
  expect(portaValida('4777')).toBe('4777')
  expect(portaValida(4801)).toBe('4801')
  expect(portaValida('80')).toBe(undefined)
  expect(portaValida('70000')).toBe(undefined)
  expect(versaoMaior('v22.11.0\n')).toBe(22)
  expect(versaoMaior('bash: node: not found')).toBe(null)
  expect(compararVersoes('0.1.9', '0.2.0')).toBeLessThan(0)
  expect(compararVersoes('0.10.0', '0.2.0')).toBeGreaterThan(0)
})
