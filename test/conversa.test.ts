// Conversa do crachá: ferramentas seguidas viram um grupo, e a decisão entre rolar sozinha para o fim
// ou mostrar a pílula "nova mensagem".

import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../shared/types.ts';
import {
  agruparConversa,
  blocoHtml,
  decidirRolagem,
  nomesResumo,
  pertoDoFim,
  prefixoIgual,
  resumoFerramentas,
} from '../web/src/ui/conversa.ts';

const fala = (id: string, role: 'user' | 'assistant' = 'assistant', text = 'oi'): ChatMessage => ({ id, role, ts: 0, text });
const ferr = (id: string, name: string, extra: Partial<NonNullable<ChatMessage['tool']>> = {}): ChatMessage => ({
  id,
  role: 'tool',
  ts: 0,
  tool: { name, summary: `${name} ${id}`, pending: false, ...extra },
});

describe('agruparConversa', () => {
  it('junta ferramentas seguidas e mantém a ordem', () => {
    const b = agruparConversa([fala('1', 'user'), ferr('2', 'Read'), ferr('3', 'Bash'), fala('4'), ferr('5', 'Edit')]);
    expect(b.map((x) => (x.tipo === 'mensagem' ? x.msg.id : x.itens.map((m) => m.id).join('+')))).toEqual(['1', '2+3', '4', '5']);
  });

  it('um aviso no meio separa os grupos', () => {
    const b = agruparConversa([ferr('1', 'Read'), { id: 'n', role: 'notice', ts: 0, text: 'compactada' }, ferr('2', 'Read')]);
    expect(b.map((x) => x.tipo)).toEqual(['ferramentas', 'mensagem', 'ferramentas']);
  });

  it('mensagem "tool" sem a ferramenta fica como mensagem', () => {
    expect(agruparConversa([{ id: 'x', role: 'tool', ts: 0 }])[0]!.tipo).toBe('mensagem');
  });

  it('lista vazia: nenhum bloco', () => {
    expect(agruparConversa([])).toEqual([]);
  });
});

describe('resumo do grupo', () => {
  it('conta por nome na ordem em que apareceram, erros e as que estão rodando', () => {
    const r = resumoFerramentas([
      ferr('1', 'Bash'),
      ferr('2', 'Read'),
      ferr('3', 'Bash', { isError: true }),
      ferr('4', 'Bash', { pending: true }),
    ]);
    expect(r).toEqual({ total: 4, nomes: [{ nome: 'Bash', vezes: 3 }, { nome: 'Read', vezes: 1 }], erros: 1, rodando: 1 });
    expect(nomesResumo(r)).toBe('Bash ×3 · Read');
  });

  it('corta nos primeiros nomes e diz quantos ficaram de fora', () => {
    const r = resumoFerramentas(['A', 'B', 'C', 'D', 'E'].map((n, i) => ferr(String(i), n)));
    expect(nomesResumo(r, 3)).toBe('A · B · C · +2');
  });

  it('grupo de uma ferramenta só aparece sem moldura de grupo; de várias, com o resumo', () => {
    expect(blocoHtml({ tipo: 'ferramentas', itens: [ferr('1', 'Read')] })).not.toContain('grupo-ferramentas');
    const html = blocoHtml({ tipo: 'ferramentas', itens: [ferr('1', 'Read'), ferr('2', 'Read', { isError: true })] });
    expect(html).toContain('grupo-ferramentas erro');
    expect(html).toContain('2 ferramentas');
    expect(html).toContain('Read ×2');
    expect(html).toContain('1 com erro');
  });

  it('balão diz quem falou e a hora, e escapa o texto', () => {
    const html = blocoHtml({ tipo: 'mensagem', msg: { id: '1', role: 'user', ts: Date.UTC(2026, 0, 1, 12), text: '<b>x</b>' } });
    expect(html).toContain('<span class="quem">Você</span>');
    expect(html).toMatch(/<time datetime="2026-01-01T12:00:00.000Z">\d{2}:\d{2}<\/time>/);
    expect(html).not.toContain('<b>x</b>');
  });
});

describe('rolagem da conversa', () => {
  it('perto do fim tem folga', () => {
    expect(pertoDoFim(1000, 600, 400)).toBe(true);
    expect(pertoDoFim(1000, 560, 400, 48)).toBe(true);
    expect(pertoDoFim(1000, 500, 400, 48)).toBe(false);
  });

  it('ao abrir vai para o fim, mesmo sem estar lá', () => {
    expect(decidirRolagem({ primeira: true, novidade: true, pertoDoFim: false })).toBe('fim');
  });

  it('nada novo: fica onde está', () => {
    expect(decidirRolagem({ primeira: false, novidade: false, pertoDoFim: false })).toBe('ficar');
    expect(decidirRolagem({ primeira: false, novidade: false, pertoDoFim: true })).toBe('ficar');
  });

  it('novidade: acompanha quem está no fim; quem subiu ganha a pílula', () => {
    expect(decidirRolagem({ primeira: false, novidade: true, pertoDoFim: true })).toBe('fim');
    expect(decidirRolagem({ primeira: false, novidade: true, pertoDoFim: false })).toBe('pilula');
  });

  it('prefixoIgual: só o fim que mudou é redesenhado', () => {
    expect(prefixoIgual(['a', 'b', 'c'], ['a', 'b', 'c', 'd'])).toBe(3);
    expect(prefixoIgual(['a', 'b', 'c'], ['a', 'b', 'C'])).toBe(2);
    expect(prefixoIgual([], ['a'])).toBe(0);
    expect(prefixoIgual(['a', 'b'], ['a', 'b'])).toBe(2);
  });
});
