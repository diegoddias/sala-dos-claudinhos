// Teclas e envio da caixa de resposta. Puro (sem DOM), testado em test/reply-keys.test.ts.
//
// Enter envia; Shift+Enter quebra linha; Enter durante composição de IME (acentos, japonês...) é da IME.

export interface KeyLike {
  key: string;
  shiftKey?: boolean;
  isComposing?: boolean;
  /** 229 = tecla ainda nas mãos da IME (alguns navegadores não marcam isComposing) */
  keyCode?: number;
}

export type ReplyKeyAction = 'enviar' | 'quebra-linha' | 'nada';

export function replyKeyAction(e: KeyLike): ReplyKeyAction {
  if (e.key !== 'Enter') return 'nada';
  if (e.isComposing || e.keyCode === 229) return 'nada';
  if (e.shiftKey) return 'quebra-linha';
  return 'enviar';
}

/**
 * Envia uma resposta por vez: texto vazio (ou só espaços) não sai, e um segundo pedido
 * enquanto o primeiro está a caminho é ignorado.
 */
export class ReplySender {
  private inFlight = false;
  private send: (text: string) => Promise<void>;
  constructor(send: (text: string) => Promise<void>) {
    this.send = send;
  }

  get busy(): boolean {
    return this.inFlight;
  }

  /** 'vazia' e 'ocupado' não chamam o envio; 'enviada' e 'falhou' dizem como terminou. */
  async submit(text: string, allowEmpty = false): Promise<{ status: 'enviada' | 'vazia' | 'ocupado' | 'falhou'; erro?: string }> {
    if (this.inFlight) return { status: 'ocupado' };
    const t = text.trim();
    // vazia só vale quando há outra coisa indo junto (anexos)
    if (!t && !allowEmpty) return { status: 'vazia' };
    this.inFlight = true;
    try {
      await this.send(t);
      return { status: 'enviada' };
    } catch (err) {
      return { status: 'falhou', erro: (err as Error)?.message || 'erro' };
    } finally {
      this.inFlight = false;
    }
  }
}
