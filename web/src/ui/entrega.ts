// Situação de cada resposta enviada pela sala e quando oferecer "Entregar agora".
// Funções puras, testadas em test/entrega.test.ts.

export type StatusResposta = 'na-fila' | 'aguardando' | 'entregue';

export interface RespostaVista {
  status: StatusResposta;
  createdAt: number;
  deliveredAt?: number;
  presa?: boolean;
  urgente?: boolean;
  como?: 'vez' | 'no-meio';
}

export interface Situacao {
  /** texto do selo, sem o tempo ("entregue" ganha o tempo na tela) */
  rotulo: string;
  /** classe da linha */
  classe: string;
  /** mostra o botão "Entregar agora" */
  podeForcar: boolean;
}

/**
 * - na fila: no servidor, o mod ainda não pegou;
 * - aguardando a vez: o mod pegou; a sessão está trabalhando e a vez dela não começou;
 * - entregue: o Claude está com ela (abriu uma vez, ou entrou no meio da vez).
 * "Entregar agora" já pedido e ainda não entregue: "entregando agora".
 */
export function situacaoResposta(r: RespostaVista): Situacao {
  if (r.status === 'entregue') {
    return { rotulo: r.como === 'no-meio' ? 'entregue no meio da vez' : 'entregue', classe: 'entregue', podeForcar: false };
  }
  if (r.presa) return { rotulo: 'não entregue: a conversa precisa do /reload-plugins', classe: `${r.status} presa`, podeForcar: false };
  if (r.urgente) return { rotulo: 'entregando agora', classe: `${r.status} urgente`, podeForcar: false };
  if (r.status === 'aguardando') return { rotulo: 'aguardando a vez', classe: 'aguardando', podeForcar: true };
  return { rotulo: 'na fila', classe: 'na-fila', podeForcar: true };
}

/**
 * A sessão está no meio de uma vez? O que o mod disse vale mais; sem isso (mod antigo), o estado
 * lido do transcript.
 */
export function sessaoOcupada(ocupadaPeloMod: boolean | undefined, estado: string): boolean {
  return ocupadaPeloMod ?? estado === 'TRABALHANDO';
}
