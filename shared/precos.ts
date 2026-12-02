// Preços por modelo, para uma ESTIMATIVA de custo. Não é a fatura: a conta do Claude pode ser assinatura
// (sem cobrança por token), ter desconto, ou rodar em outra plataforma com outro preço.
//
// Fonte: tabela de modelos da skill claude-api do Claude Code 2.1.309 (cache de 06/10/2026),
// preços da API da Anthropic em US$ por milhão de tokens. Para editar: mude a linha e a data abaixo.
// Escrita no cache custa 1,25 × a entrada (5 min) ou 2 × (1 h); a leitura de cache tem preço próprio.

export const PRECOS_DATA = '2026-10-06';
export const PRECOS_FONTE = 'tabela de modelos da skill claude-api do Claude Code (cache de 06/10/2026)';

export interface Preco {
  /** US$ por milhão de tokens */
  entrada: number;
  saida: number;
  cacheLeitura: number;
}

export const PRECOS: Record<string, Preco> = {
  'claude-fable-5-1': { entrada: 10, saida: 50, cacheLeitura: 0.25 },
  'claude-mythos-5-1': { entrada: 10, saida: 50, cacheLeitura: 0.25 },
  'claude-fable-5': { entrada: 10, saida: 50, cacheLeitura: 1 },
  'claude-mythos-5': { entrada: 10, saida: 50, cacheLeitura: 1 },
  'claude-opus-5-5': { entrada: 4, saida: 20, cacheLeitura: 0.2 },
  'claude-opus-5': { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  'claude-opus-4-8': { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  'claude-opus-4-7': { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  'claude-opus-4-6': { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cacheLeitura: 0.2 },
  'claude-sonnet-5': { entrada: 2, saida: 10, cacheLeitura: 0.2 },
  'claude-sonnet-4-6': { entrada: 3, saida: 15, cacheLeitura: 0.3 },
  // Haiku 5.5: preço até 100 mil tokens de prompt (acima disso é maior; a estimativa ignora)
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5, cacheLeitura: 0.01 },
  'claude-haiku-4-5': { entrada: 1, saida: 5, cacheLeitura: 0.1 },
};

export const ESCRITA_5M = 1.25;
export const ESCRITA_1H = 2;

/** Tira sufixos como "[1m]" e "-20251001" do id do modelo. */
export function modeloBase(modelo: string): string {
  return modelo.replace(/\[.*?\]$/, '').replace(/-\d{8}$/, '').trim().toLowerCase();
}

export function precoDe(modelo: string): Preco | undefined {
  return PRECOS[modeloBase(modelo)];
}
