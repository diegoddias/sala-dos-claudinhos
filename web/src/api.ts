// Conversa com o servidor local. Toda escrita leva o cabeçalho x-sala; a ponte leva o token.

import type { AppConfig, ChatMessage, ConsumoDetalhe, DiaResposta, SessionInfo } from '../../shared/types.ts';
import type { PerguntaPonte } from './ui/pergunta.ts';
import type { ComandoSala } from './ui/comandos.ts';
import { paraBase64 } from './ui/anexos.ts';
import type { AnexoVisto, ModeloDaSessao } from './ui/escolha.ts';
import type { CandidataSala } from '../../shared/ponte-lista.ts';
import type { CapacidadesNova, EstadoNovaSala, PastaConhecida } from './ui/nova.ts';
import type { BilheteSala } from './mural.ts';

export interface AgenteSala {
  name: string;
  description: string;
  source: string;
}

const TOKEN = document.querySelector<HTMLMetaElement>('meta[name="sala-token"]')?.content ?? '';
export const HAS_TOKEN = /^[0-9a-f]{64}$/.test(TOKEN);

export interface PonteResumo {
  /** `pergunta`: id da pergunta com opções aberta para a sala responder */
  [sessionId: string]: { conectada: boolean; naFila: number; pergunta?: string };
}

export interface PonteEstado {
  conectada: boolean;
  /** a sessão está no meio de uma vez, segundo o mod (ausente com mod antigo) */
  ocupada?: boolean;
  ultimoContato?: number;
  respostas: Array<{
    id: string;
    text: string;
    status: 'na-fila' | 'aguardando' | 'entregue';
    createdAt: number;
    deliveredAt?: number;
    presa?: boolean;
    urgente?: boolean;
    como?: 'vez' | 'no-meio';
    anexos?: AnexoVisto[];
    /** modelo, esforço e agente escolhidos na sala para esta resposta */
    escolha?: { modelo?: string; esforco?: string; fixar?: boolean; agente?: string };
  }>;
  pergunta?: PerguntaPonte;
  /** o modelo da sessão e o que a sala fixou, segundo o mod (ausente com mod antigo) */
  modelo?: ModeloDaSessao;
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { erro?: string }).erro || `erro ${res.status}`);
  return body as T;
}

const writeHeaders = { 'content-type': 'application/json', 'x-sala': '1' };
const ponteHeaders = () => ({ 'x-sala': '1', 'x-sala-token': TOKEN });

export interface ConsumoResposta {
  sessoes: ConsumoDetalhe[];
  precos: { data: string; fonte: string; estimativa: true };
}

export const api = {
  /** tokens por sessão (todas as da sala, ou só uma) e a tabela de preços da estimativa */
  consumo: (sessionId?: string) =>
    fetch(`/api/consumo${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`).then((r) => json<ConsumoResposta>(r)),
  /** números de hoje de cada conversa da sala (Claude do dia e conquistas) */
  dia: () => fetch('/api/dia').then((r) => json<DiaResposta>(r)),
  messages: (id: string, agentId?: string) =>
    fetch(`/api/sessions/${id}/messages${agentId ? `?agent=${encodeURIComponent(agentId)}` : ''}`).then((r) => json<ChatMessage[]>(r)),
  config: () => fetch('/api/config').then((r) => json<AppConfig>(r)),
  saveConfig: (cfg: AppConfig) =>
    fetch('/api/config', { method: 'PUT', headers: writeHeaders, body: JSON.stringify(cfg) }).then((r) => json<AppConfig>(r)),
  ponteEstado: (sessionId: string) =>
    fetch(`/api/ponte/estado?sessionId=${sessionId}`, { headers: ponteHeaders() }).then((r) => json<PonteEstado>(r)),
  enviarResposta: (sessionId: string, text: string, anexos: string[] = [], urgente = false, escolha?: Record<string, unknown>) =>
    fetch('/api/ponte/enviar', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId, text, ...(anexos.length ? { anexos } : {}), ...(urgente ? { urgente: true } : {}), ...(escolha ? { escolha } : {}) }),
    }).then((r) => json<{ id: string; status: string }>(r)),
  agentes: (sessionId: string) =>
    fetch(`/api/ponte/agentes?sessionId=${sessionId}`, { headers: ponteHeaders() }).then((r) =>
      json<{ fonte: 'sessao' | 'disco'; agentes: AgenteSala[] }>(r),
    ),
  /** O arquivo de um anexo já enviado, com o token (um link comum não leva cabeçalho). */
  anexoArquivo: async (sessionId: string, id: string): Promise<Blob> => {
    const res = await fetch(`/api/ponte/anexo-arquivo?sessionId=${sessionId}&id=${encodeURIComponent(id)}`, { headers: ponteHeaders() });
    if (!res.ok) await json(res);
    return res.blob();
  },
  /** "Entregar agora" numa resposta que ainda não chegou ao Claude */
  entregarAgora: (sessionId: string, id: string) =>
    fetch('/api/ponte/urgente', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId, id }),
    }).then((r) => json<{ id: string; status: string; urgente: true }>(r)),
  enviarAnexo: async (sessionId: string, file: File, nome: string) =>
    fetch('/api/ponte/anexo', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId, nome, tipo: file.type, base64: await paraBase64(file) }),
    }).then((r) => json<{ id: string; nome: string; tamanho: number; tipo: string }>(r)),
  comandos: (sessionId: string) =>
    fetch(`/api/ponte/comandos?sessionId=${sessionId}`, { headers: ponteHeaders() }).then((r) =>
      json<{ fonte: 'sessao' | 'disco'; comandos: ComandoSala[] }>(r),
    ),
  /** as conversas deste PC que ainda não estão na sala */
  candidatas: () =>
    fetch('/api/ponte/candidatas', { headers: ponteHeaders() }).then((r) => json<{ candidatas: CandidataSala[] }>(r)).then((b) => b.candidatas),
  /** põe a conversa na lista da ponte (nome curto opcional) */
  chamarConversa: (sessionId: string, nome?: string) =>
    fetch('/api/ponte/chamar', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId, ...(nome ? { nome } : {}) }),
    }).then((r) => json<{ ok: true; id: string; nome?: string }>(r)),
  /** tira a conversa da lista da ponte */
  /** troca o apelido da conversa na sala (vazio = volta o título) */
  renomear: (sessionId: string, nome: string) =>
    fetch('/api/ponte/renomear', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId, nome }),
    }).then((r) => json<{ ok: true; id: string; nome?: string }>(r)),
  tirarDaSala: (sessionId: string) =>
    fetch('/api/ponte/tirar', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId }),
    }).then((r) => json<{ ok: true; id: string }>(r)),
  /** pastas de trabalho conhecidas, para a conversa nova */
  pastas: () =>
    fetch('/api/ponte/pastas', { headers: ponteHeaders() }).then((r) => json<{ pastas: PastaConhecida[] }>(r)).then((b) => b.pastas),
  /** o pedido de conversa nova em andamento e o último resultado */
  novaEstado: () => fetch('/api/ponte/nova', { headers: ponteHeaders() }).then((r) => json<EstadoNovaSala>(r)),
  /** abre uma conversa nova no app, na pasta; a sala chama ela quando aparecer */
  novaConversa: (pasta: string, nome?: string, primeira?: string) =>
    fetch('/api/ponte/nova', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ pasta, ...(nome ? { nome } : {}), ...(primeira ? { primeira } : {}) }),
    }).then((r) => json<EstadoNovaSala>(r)),
  /** quem está no ar e o que funciona no PC da sala (conversa nova pelo app ou pelo terminal, janela de pastas) */
  versao: () => fetch('/api/versao').then((r) => json<CapacidadesNova & { versao: string }>(r)),
  /** abre a janela de pastas do sistema (no PC da sala); null = a pessoa cancelou */
  escolherPasta: () =>
    fetch('/api/ponte/escolher-pasta', { method: 'POST', headers: { ...writeHeaders, ...ponteHeaders() }, body: '{}' })
      .then((r) => json<{ pasta: string | null }>(r))
      .then((b) => b.pasta),
  novaCancelar: () =>
    fetch('/api/ponte/nova-cancelar', { method: 'POST', headers: { ...writeHeaders, ...ponteHeaders() }, body: '{}' }).then((r) => json<EstadoNovaSala>(r)),
  /** os bilhetes do mural de recados */
  mural: () => fetch('/api/ponte/mural', { headers: ponteHeaders() }).then((r) => json<{ bilhetes: BilheteSala[] }>(r)).then((b) => b.bilhetes),
  muralPregar: (texto: string, cor: number) =>
    fetch('/api/ponte/mural/pregar', { method: 'POST', headers: { ...writeHeaders, ...ponteHeaders() }, body: JSON.stringify({ texto, cor }) }).then((r) => json<BilheteSala>(r)),
  muralTirar: (id: string) =>
    fetch('/api/ponte/mural/tirar', { method: 'POST', headers: { ...writeHeaders, ...ponteHeaders() }, body: JSON.stringify({ id }) }).then((r) => json<{ ok: true }>(r)),
  /** marca o bilhete como entregue, depois de mandado por enviarResposta (o servidor confere a resposta na fila) */
  muralEntregue: (id: string, sessionId: string, replyId: string) =>
    fetch('/api/ponte/mural/entregue', { method: 'POST', headers: { ...writeHeaders, ...ponteHeaders() }, body: JSON.stringify({ id, sessionId, replyId }) }).then((r) =>
      json<BilheteSala>(r),
    ),
  responderPergunta: (sessionId: string, toolUseId: string, respostas: Array<{ escolhas: string[]; outro?: string }>) =>
    fetch('/api/ponte/responder-pergunta', {
      method: 'POST',
      headers: { ...writeHeaders, ...ponteHeaders() },
      body: JSON.stringify({ sessionId, toolUseId, respostas }),
    }).then((r) => json<{ ok: boolean; status: string }>(r)),
};

export function connectEvents(handlers: {
  sessions: (list: SessionInfo[]) => void;
  config: (cfg: AppConfig) => void;
  ponte: (p: PonteResumo) => void;
  ponteResposta: (sessionId: string) => void;
  online: (on: boolean) => void;
  /** pedido de conversa nova mudou (abriu, entrou, expirou, cancelou) */
  nova?: (e: EstadoNovaSala) => void;
  /** o mural de recados mudou */
  mural?: (bilhetes: BilheteSala[]) => void;
}): void {
  const es = new EventSource('/api/events');
  es.addEventListener('sessions', (e) => handlers.sessions(JSON.parse((e as MessageEvent).data)));
  es.addEventListener('config', (e) => handlers.config(JSON.parse((e as MessageEvent).data)));
  es.addEventListener('ponte', (e) => handlers.ponte(JSON.parse((e as MessageEvent).data)));
  es.addEventListener('ponte-resposta', (e) => handlers.ponteResposta(JSON.parse((e as MessageEvent).data).sessionId));
  es.addEventListener('ponte-pergunta', (e) => handlers.ponteResposta(JSON.parse((e as MessageEvent).data).sessionId));
  es.addEventListener('ponte-nova', (e) => handlers.nova?.(JSON.parse((e as MessageEvent).data)));
  es.addEventListener('mural', (e) => handlers.mural?.(JSON.parse((e as MessageEvent).data).bilhetes));
  es.addEventListener('open', () => handlers.online(true));
  es.addEventListener('error', () => handlers.online(false));
}
