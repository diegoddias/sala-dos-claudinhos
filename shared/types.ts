// Tipos compartilhados entre o servidor e a sala (front).

export type SessionState = 'TRABALHANDO' | 'DUVIDA' | 'PARADO';

export interface SubagentInfo {
  /** id do tool_use que criou o subagente (toolu_...) */
  toolUseId: string;
  /** id do transcript do subagente (agent-<agentId>.jsonl), quando achado */
  agentId?: string;
  description: string;
  agentType?: string;
  background: boolean;
}

export interface OpenQuestion {
  question: string;
  options: string[];
}

export type ActivityKind =
  | 'editando' | 'lendo' | 'terminal' | 'testes' | 'commit' | 'push' | 'build'
  | 'agentes' | 'web' | 'esperando' | 'pensando' | 'outra';

export interface UsoDeNavegador {
  tipo: 'chrome' | 'app';
  /** quando (ms) foi o último uso */
  em: number;
  /** o Claude fechou a última aba dele no Chrome depois desse uso: o símbolo sai na hora */
  fechou?: boolean;
}

/** Qual navegador uma ferramenta usa, pelo nome: Claude in Chrome ou o navegador do app. */
export function navegadorDaFerramenta(nome: string): UsoDeNavegador['tipo'] | null {
  if (nome.startsWith('mcp__claude-in-chrome__')) return 'chrome';
  if (nome.startsWith('mcp__Claude_Browser__') || nome.startsWith('mcp__Claude_Preview__')) return 'app';
  return null;
}

export interface Activity {
  kind: ActivityKind;
  /** frase curta: 'editando sessions.ts', 'rodando npm test' */
  label: string;
  /** arquivo ou comando completo (cortado) */
  detail?: string;
  tool?: string;
}

export interface SessionInfo {
  id: string;
  projectSlug: string;
  cwd?: string;
  gitBranch?: string;
  title: string;
  titleSource: 'desktop' | 'custom-title' | 'agent-name' | 'ai-title' | 'primeira-mensagem' | 'id';
  state: SessionState;
  stateReason: string;
  lastActivity: number;
  subagents: SubagentInfo[];
  /** id da sessão no app desktop (local_<uuid>), se o app conhece a sessão */
  desktopSessionId?: string;
  archived: boolean;
  costume: string;
  /** perguntas de um AskUserQuestion aberto (só leitura na sala; responde-se no app) */
  openQuestions?: OpenQuestion[];
  /** o que está fazendo no código agora (a partir do último tool_use) */
  activity?: Activity;
  /** arquivos editados/escritos no trecho lido do transcript, mais recente primeiro */
  filesTouched: string[];
  /**
   * Fim (ms) da última vez do Claude que terminou com texto para a pessoa (stop_reason end_turn),
   * no trecho lido do transcript. Ausente quando não há. A sala usa para o pontinho azul de "não lida".
   */
  ultimaRespostaEm?: number;
  /**
   * O último uso de navegador no trecho lido do transcript: o Chrome da pessoa (Claude in Chrome) ou
   * o navegador do app. A sala mostra o símbolo enquanto o uso é recente.
   */
  navegador?: UsoDeNavegador;
  /** rótulo dado na lista da ponte (ponte-sessoes.json), quando houver */
  ponteNome?: string;
  /** o modelo da última resposta do Claude no transcript (message.model), ex.: claude-opus-5-5 */
  modelo?: string;
  /** limites do plano, contexto e custo, segundo o mod da ponte (a última medida; ausente sem mod novo) */
  medida?: Medida;
  /** consumo de tokens, resumido (detalhe em GET /api/consumo) */
  consumo?: ConsumoResumo;
  /** o último commit, push ou teste que passou (no trecho lido): a sala solta confete quando muda */
  festa?: Festa;
  /** a última ferramenta que voltou com erro (no trecho lido): a sala solta fumacinha quando muda */
  tropeco?: { em: number };
}

export type TipoFesta = 'commit' | 'push' | 'testes';

export interface Festa {
  tipo: TipoFesta;
  /** quando o resultado voltou (ms) */
  em: number;
}

/** Os números de hoje de uma conversa (com os subagentes), para o Claude do dia e as conquistas. */
export interface DiaNumeros {
  /** ferramentas usadas (tool_use) */
  ferramentas: number;
  /** arquivos distintos editados ou escritos */
  arquivos: number;
  /** agentes secretos chamados (Agent/Task) */
  agentes: number;
  /** soma dos intervalos entre eventos seguidos do dia, só os menores que 5 min */
  ativoMs: number;
  /** a maior sequência sem intervalo de 5 min ou mais */
  maiorSequenciaMs: number;
  /** teve atividade antes das 7h */
  madrugador: boolean;
  /** teve atividade depois das 22h */
  coruja: boolean;
  /** primeiro evento do dia (ms): quem chegou primeiro ganha o empate */
  primeiroEm?: number;
  /** último evento do dia (ms): a plantinha murcha sem ninguém trabalhando há 2 h */
  ultimoEm?: number;
  /** git commit e git push que deram certo hoje (a plantinha cresce); ausente = nenhum */
  commits?: number;
}

export interface DiaSessao extends DiaNumeros {
  sessionId: string;
  /** a leitura não cobre o dia todo: os números podem estar abaixo do real */
  parcial: boolean;
}

/** GET /api/dia */
export interface DiaResposta {
  /** dia (America/Sao_Paulo), AAAA-MM-DD */
  dia: string;
  sessoes: DiaSessao[];
}

/**
 * Uma janela de limite do plano, como o motor do Claude Code mede (`SessionRateLimit`):
 * `five_hour` (a janela de 5 horas), `seven_day` (a semanal) ou o `spend_limit` de um gateway.
 */
export interface MedidaJanela {
  kind: string;
  /** quanto da janela já foi usado, de 0 a 100 (uma casa decimal; passa de 100 num spend_limit estourado) */
  percentUsed: number;
  /** quando a janela recomeça, ISO 8601 */
  resetsAt?: string;
}

/** O enchimento da janela de contexto. */
export interface MedidaContexto {
  /** tokens de entrada da última resposta (null antes da primeira) */
  used: number | null;
  /** tamanho da janela de contexto do modelo, em tokens */
  total: number;
  /** used / total, de 0 a 100 (null antes da primeira resposta) */
  pct: number | null;
}

/** O contexto de um subagente, tirado do `usage` do último pedido dele ao modelo (`turn.step`). */
export interface MedidaAgente {
  agentId: string;
  /** a descrição da tarefa e o tipo, de `$.agent.list()`, quando o mod achou */
  descricao?: string;
  tipo?: string;
  /** o modelo que respondeu */
  model?: string;
  /** tokens de entrada do último pedido (sem cache + cache lido + cache escrito) */
  used: number;
  /** a janela, só quando o subagente usa o mesmo modelo da sessão (o motor não dá a janela dele) */
  total?: number;
  pct?: number;
  /** ms */
  measuredAt: number;
}

/**
 * O que o mod publica em `POST /api/ponte/medida` (com `sessionId`) e o que a sessão leva como
 * `medida` no snapshot e no SSE `sessions`.
 */
export interface Medida {
  /** janelas `five_hour`, `seven_day` (e `spend_limit`); vazia fora de assinatura ou antes da 1ª leitura */
  rateLimits: MedidaJanela[];
  context: MedidaContexto;
  /** o modelo da sessão, como o /model mostra */
  model?: string;
  /** custo da sessão até aqui, em dólares, quando o motor tem */
  cost?: { usd: number };
  /** quando o mod mediu (ms) */
  measuredAt: number;
  /** subagentes medidos na última meia hora (até 12) */
  agentes?: MedidaAgente[];
}

/** Tokens de uma ou mais chamadas ao modelo (message.usage). */
export interface Uso {
  /** input_tokens */
  entrada: number;
  /** output_tokens */
  saida: number;
  /** cache_creation_input_tokens */
  cacheEscrita: number;
  /** cache_read_input_tokens */
  cacheLeitura: number;
}

/** O que vai no snapshot/SSE: pouco, para a parede e a plaquinha. */
export interface ConsumoResumo {
  /** total de tokens de hoje (entrada + saída + cache), com os subagentes */
  hoje: number;
  /** tamanho estimado do contexto na última chamada (entrada + cache lido + cache escrito) */
  contexto?: number;
  /** o trecho lido não cobre o dia todo: o número de hoje pode estar abaixo do real */
  parcial?: boolean;
}

export interface ConsumoModelo {
  modelo: string;
  hoje: Uso;
  total: Uso;
  /** US$, estimativa pela tabela de preços; ausente se o modelo não está na tabela */
  custoHoje?: number;
  custoTotal?: number;
}

export interface ConsumoSubagente {
  agentId: string;
  descricao?: string;
  tipo?: string;
  hoje: Uso;
  total: Uso;
  contexto?: number;
}

export interface ConsumoDetalhe {
  sessionId: string;
  /** dia (America/Sao_Paulo) usado para "hoje", AAAA-MM-DD */
  dia: string;
  /** sessão + subagentes */
  hoje: Uso;
  total: Uso;
  /** só a conversa principal */
  principal: { hoje: Uso; total: Uso };
  porModelo: ConsumoModelo[];
  /** da última mensagem da pessoa até agora (com os subagentes) */
  ultimaVez?: Uso & { desde: number };
  contexto?: number;
  modeloAtual?: string;
  subagentes: ConsumoSubagente[];
  /** primeiro registro lido (ms); antes disso o arquivo não foi lido */
  desde?: number;
  /** a janela lida não cobre o dia todo */
  parcial: boolean;
  custoHoje?: number;
  custoTotal?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'notice';
  ts: number;
  text?: string;
  /** mensagem da pessoa que chegou pela sala (o envelope do Claude Code foi tirado) */
  viaSala?: boolean;
  tool?: {
    name: string;
    summary: string;
    result?: string;
    isError?: boolean;
    pending: boolean;
  };
}

export interface SessionOverride {
  visible?: boolean;
  label?: string;
  costume?: string;
}

export interface AppConfig {
  onlyRecent: boolean;
  hoursWindow: number;
  maxAvatars: number;
  sound: boolean;
  sessions: Record<string, SessionOverride>;
}

export const DEFAULT_CONFIG: AppConfig = {
  onlyRecent: true,
  hoursWindow: 24,
  maxAvatars: 12,
  sound: false,
  sessions: {},
};
