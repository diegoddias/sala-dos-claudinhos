// sala-dos-claudinhos: o plugin único da Sala dos Claudinhos.
//
// - A ponte (ponte.ts, a mesma do mod sala-ponte) entrega nesta conversa as respostas escritas na sala.
// - O comando /sala-dos-claudinhos põe a conversa na sala e sobe a sala se ela não estiver no ar:
//   o servidor vem no próprio plugin (servidor/sala.mjs) e sobe pelo iniciador (servidor/iniciar.mjs),
//   desacoplado da conversa, para continuar no ar quando ela fechar.
//     /sala-dos-claudinhos [apelido]        entra (ou troca o apelido) e sobe a sala
//     /sala-dos-claudinhos sair             tira esta conversa da sala
//     /sala-dos-claudinhos reiniciar        troca a sala no ar pela versão deste plugin
//     /sala-dos-claudinhos sempre           a sala sobe com o computador (e volta se cair)
//     /sala-dos-claudinhos sempre desligar  desfaz o "sempre"
//     /sala-dos-claudinhos estado           só diz se a sala está no ar
// - Ao abrir uma conversa que já está na sala, sobe a sala se ela não responder e avisa se a que
//   está no ar é mais velha que o plugin.
// - Precisa do Node.js (o do PATH; senão a variável SALA_NODE, o caminho em
//   ~/.sala-dos-claudinhos/node.txt ou as pastas de sempre: %LOCALAPPDATA%\Programs\node\node.exe no
//   Windows; ~/.local/node/bin/node, o do nvm, do Homebrew e do sistema no macOS e no Linux, porque o
//   app desktop aberto pelo Dock não tem o PATH do terminal). Sem ele, o comando explica como instalar.

import type { EngineInterface, Register } from 'claude-code'
import { register as registrarPonte, configurarPonte, entrarOuSair, ligarPonte, parseAllowlist } from './ponte.ts'

const COMANDO = 'sala-dos-claudinhos'
export const NODE_MINIMO = 22
const PORTA_PADRAO = '4777'

const estado = { porta: PORTA_PADRAO, comando: COMANDO as string, avisou: false }

export type Resultado = { ok: boolean; estado: string; mensagem: string; url?: string; versao?: string; versaoNoAr?: string }

export const SEM_NODE = [
  `A Sala dos Claudinhos precisa do Node.js ${NODE_MINIMO} ou mais novo, e não achei o Node neste computador.`,
  '',
  'Instale a versão LTS em https://nodejs.org (botão "LTS"). Sem admin:',
  '- Windows: o arquivo .zip, descompactado em %LOCALAPPDATA%\\Programs\\node;',
  '- macOS: brew install node, ou o arquivo .tar.gz descompactado em ~/.local/node;',
  '- Linux: o pacote da distribuição, ou o arquivo .tar.xz descompactado em ~/.local/node.',
  'Ou peça aqui mesmo: "instala o Node e sobe a Sala dos Claudinhos para mim".',
  `Depois rode /${COMANDO} de novo (se instalou num lugar diferente, grave o caminho do node em .sala-dos-claudinhos/node.txt, na sua pasta de usuário).`,
].join('\n')

export function portaValida(v: unknown): string | undefined {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''
  const n = Number(s)
  return /^\d{4,5}$/.test(s) && n >= 1024 && n <= 65535 ? s : undefined
}

/** A versão maior do `node --version` ("v22.11.0" → 22); null se não for uma. */
export function versaoMaior(saida: string): number | null {
  const m = /^v(\d+)\./.exec(saida.trim())
  return m ? Number(m[1]) : null
}

/** Compara "1.2.3"; <0 quando a é mais velha. */
export function compararVersoes(a: string, b: string): number {
  const pa = a.split(/[.+-]/).slice(0, 3).map(x => Number.parseInt(x, 10) || 0)
  const pb = b.split(/[.+-]/).slice(0, 3).map(x => Number.parseInt(x, 10) || 0)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** O que a pessoa pediu no comando. */
export function lerPedido(args: string): { acao: 'entrar' | 'sair' | 'reiniciar' | 'sempre' | 'sempre-desligar' | 'estado'; apelido: string } {
  const t = args.trim().replace(/\s+/g, ' ')
  const l = t.toLowerCase()
  if (/^(sair|remover|desligar)$/.test(l)) return { acao: 'sair', apelido: '' }
  if (l === 'reiniciar') return { acao: 'reiniciar', apelido: '' }
  if (/^sempre (desligar|tirar|parar|nao|não)$/.test(l)) return { acao: 'sempre-desligar', apelido: '' }
  if (l === 'sempre') return { acao: 'sempre', apelido: '' }
  if (l === 'estado' || l === 'status') return { acao: 'estado', apelido: '' }
  return { acao: 'entrar', apelido: t }
}

/** A última linha JSON que o iniciador escreveu. */
export function lerResultado(stdout: string): Resultado | null {
  const linhas = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  for (let i = linhas.length - 1; i >= 0; i--) {
    try {
      const v = JSON.parse(linhas[i]!) as Resultado
      if (v && typeof v === 'object' && typeof v.mensagem === 'string' && typeof v.ok === 'boolean') return v
    } catch {
      /* linha que não é JSON */
    }
  }
  return null
}

async function salaHome($: EngineInterface): Promise<string> {
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
  return (await $.env.get('SALA_HOME')) || `${home}/.sala-dos-claudinhos`
}

/** O node para rodar a sala: o do PATH, o configurado ou o da pasta padrão sem admin. */
async function acharNode($: EngineInterface): Promise<{ node: string } | { velho: string } | null> {
  const candidatos: string[] = ['node']
  const env = await $.env.get('SALA_NODE')
  if (env) candidatos.push(env.trim())
  try {
    const f = `${await salaHome($)}/node.txt`
    if (await $.fs.exists(f)) {
      const p = String(await $.fs.read(f)).split(/\r?\n/)[0]!.trim()
      if (p) candidatos.push(p)
    }
  } catch {
    /* sem arquivo */
  }
  const local = await $.env.get('LOCALAPPDATA')
  if (local) candidatos.push(`${local}/Programs/node/node.exe`)
  else candidatos.push(...(await nodesDoUnix($)))
  let velho: string | undefined
  for (const c of candidatos) {
    try {
      const r = await $.process.run([c, '--version'], { timeoutMs: 15_000 })
      const maior = r.exitCode === 0 ? versaoMaior(r.stdout) : null
      if (maior === null) continue
      if (maior >= NODE_MINIMO) return { node: c }
      velho ??= r.stdout.trim()
    } catch {
      /* não existe ou não roda */
    }
  }
  return velho ? { velho } : null
}

/**
 * macOS e Linux: onde o Node costuma estar quando não está no PATH (o app aberto pelo Dock ou pelo
 * menu não lê o .zshrc): o da skill (~/.local/node), o do nvm, o do Homebrew e o do sistema.
 */
export async function nodesDoUnix($: EngineInterface): Promise<string[]> {
  const home = (await $.env.get('HOME')) || ''
  const nvm = await $.env.get('NVM_BIN')
  return [
    ...(home ? [`${home}/.local/node/bin/node`] : []),
    ...(nvm ? [`${nvm}/node`] : []),
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    '/usr/bin/node',
  ]
}

/** Roda o iniciador do pacote com o node achado. */
async function iniciador($: EngineInterface, args: string[]): Promise<Resultado> {
  const achado = await acharNode($)
  if (!achado) return { ok: false, estado: 'sem-node', mensagem: SEM_NODE }
  if ('velho' in achado)
    return { ok: false, estado: 'sem-node', mensagem: `O Node deste computador é o ${achado.velho}; a sala precisa do ${NODE_MINIMO} ou mais novo.\n\n${SEM_NODE}` }
  const script = `${$.plugin.root}/servidor/iniciar.mjs`
  try {
    const r = await $.process.run([achado.node, script, ...args, '--porta', estado.porta, '--json'], {
      cwd: $.plugin.root,
      env: { SALA_PORT: estado.porta },
      timeoutMs: 60_000,
    })
    const res = lerResultado(r.stdout)
    if (res) return res
    const erro = (r.stderr || r.stdout).trim().split(/\r?\n/)[0] ?? ''
    return { ok: false, estado: 'erro', mensagem: `O iniciador da sala falhou${erro ? `: ${erro.slice(0, 300)}` : ''}.` }
  } catch {
    return { ok: false, estado: 'erro', mensagem: 'Não consegui rodar o iniciador da sala (servidor/iniciar.mjs do plugin).' }
  }
}

async function versaoDoPlugin($: EngineInterface): Promise<string> {
  try {
    const m = JSON.parse(String(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`))) as { version?: unknown }
    return typeof m.version === 'string' ? m.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

/** A sala responde? Com a versão dela ('antiga' = de antes do /api/versao). */
async function sondar($: EngineInterface): Promise<{ tipo: 'nao-responde' } | { tipo: 'sala'; versao: string } | { tipo: 'outro' }> {
  try {
    const r = await $.http.fetch(`http://127.0.0.1:${estado.porta}/api/versao`)
    try {
      const b = JSON.parse(r.text || '{}') as Record<string, unknown>
      if (r.status === 200 && b.nome === 'sala-dos-claudinhos' && typeof b.versao === 'string') return { tipo: 'sala', versao: b.versao }
      if (r.status === 404 && b.erro === 'rota desconhecida') return { tipo: 'sala', versao: '0.1.0' }
    } catch {
      /* não é a sala */
    }
    return { tipo: 'outro' }
  } catch {
    return { tipo: 'nao-responde' }
  }
}

/** Conversa da lista abrindo: sobe a sala se ela não responder; avisa se a do ar é mais velha. */
async function aoAbrir($: EngineInterface): Promise<void> {
  const home = await salaHome($)
  const ids = parseAllowlist(await $.fs.read(`${home}/ponte-sessoes.json`).catch(() => ''))
  if (!ids || !ids.has((await $.session.id()).toLowerCase())) return
  const s = await sondar($)
  if (s.tipo === 'outro') return
  if (s.tipo === 'sala') {
    if (!estado.avisou && compararVersoes(s.versao, await versaoDoPlugin($)) < 0) {
      estado.avisou = true
      $.ui.toast(`A Sala dos Claudinhos no ar é mais velha que o plugin. Para trocar: /${estado.comando} reiniciar`)
    }
    return
  }
  const r = await iniciador($, ['subir'])
  if (r.estado === 'subiu') $.ui.toast(`Sala dos Claudinhos no ar: ${r.url}`)
}

async function rodarComando($: EngineInterface, args: string): Promise<string> {
  const p = lerPedido(args)
  if (p.acao === 'sair') return entrarOuSair($, 'sair')
  if (p.acao === 'reiniciar') return (await iniciador($, ['reiniciar'])).mensagem
  if (p.acao === 'sempre') return (await iniciador($, ['sempre'])).mensagem
  if (p.acao === 'sempre-desligar') return (await iniciador($, ['sempre-desligar'])).mensagem
  if (p.acao === 'estado') return (await iniciador($, ['estado'])).mensagem
  // entrar: a lista primeiro (funciona com a sala fechada e sem Node), depois a sala
  const entrou = await entrarOuSair($, p.apelido)
  const r = await iniciador($, ['subir'])
  const abrir = r.url ? `\nAbra no navegador: ${r.url}` : ''
  return `${entrou}\n\n${r.mensagem}${r.url && !r.mensagem.includes(r.url) ? abrir : ''}`
}

export const register: Register = (on, options) => {
  // a porta das configurações do plugin; deixada no padrão, vale a variável SALA_PORT (se houver)
  const escolhida = portaValida(options?.porta)
  estado.porta = escolhida ?? PORTA_PADRAO
  // a ponte de sempre, com a mesma porta; o comando fica aqui
  configurarPonte({ porta: estado.porta, semComando: true })

  on('command.run', { command: COMANDO }, async ($, e, next) => {
    if (e.command !== COMANDO && e.command !== estado.comando) return next(e)
    try {
      return { text: await rodarComando($, e.args ?? '') }
    } catch {
      return { text: 'Não consegui terminar o comando da Sala dos Claudinhos. Tente de novo.' }
    }
  })

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    if (!escolhida || escolhida === PORTA_PADRAO) {
      const doAmbiente = portaValida(await $.env.get('SALA_PORT'))
      if (doAmbiente) {
        estado.porta = doAmbiente
        configurarPonte({ porta: estado.porta, semComando: true })
      }
    }
    try {
      const r = await $.command.register({
        name: COMANDO,
        description: 'Põe esta conversa na Sala dos Claudinhos e sobe a sala (sair, reiniciar, sempre, sempre desligar)',

        argumentHint: '[apelido | sair | reiniciar | sempre | sempre desligar | estado]',
        immediate: true,
      })
      estado.comando = r.command
    } catch {
      /* sem o comando, a sala ainda chama pelo botão Chamar */
    }
    // a ponte (consulta a fila da sala a cada ~2 s, só se esta conversa estiver na lista)
    ligarPonte($)
    // sem esperar: a conversa abre na hora
    void aoAbrir($).catch(() => undefined)
    return result
  })

  registrarPonte(on, options)
}
