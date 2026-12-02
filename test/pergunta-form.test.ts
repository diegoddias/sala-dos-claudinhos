// O rascunho do formulário da pergunta na sala: cliques, Outro e a resposta que vai ao servidor.

import { describe, expect, it } from 'vitest';
import { alternar, escreverOutro, formHtml, novoRascunho, respostaPronta, type PerguntaPonte } from '../web/src/ui/pergunta.ts';
import { buildAnswers, parseQuestions } from '../server/pergunta.ts';

const P: PerguntaPonte = {
  toolUseId: 'toolu_1',
  status: 'aberta',
  createdAt: 1,
  questions: [
    { question: 'Qual cor?', header: 'Cor', multiSelect: false, options: [{ label: 'Vermelho' }, { label: 'Azul', description: 'calmo' }] },
    { question: 'Quais frutas?', header: 'Frutas', multiSelect: true, options: [{ label: 'Maçã' }, { label: 'Uva' }, { label: 'Pera' }] },
  ],
};

describe('formulário da pergunta', () => {
  it('uma escolha troca; várias ligam e desligam; a ordem segue as opções', () => {
    const r = novoRascunho(P);
    alternar(r, P.questions[0]!, 0, 'Vermelho');
    alternar(r, P.questions[0]!, 0, 'Azul');
    alternar(r, P.questions[1]!, 1, 'Pera');
    alternar(r, P.questions[1]!, 1, 'Maçã');
    alternar(r, P.questions[1]!, 1, 'Uva');
    alternar(r, P.questions[1]!, 1, 'Uva');
    const ready = respostaPronta(r, P.questions);
    expect(ready).toEqual({ ok: true, respostas: [{ escolhas: ['Azul'] }, { escolhas: ['Maçã', 'Pera'] }] });
    // e o servidor aceita exatamente isso
    const srv = buildAnswers(parseQuestions(P.questions)!, ready.ok ? ready.respostas : null);
    expect(srv).toEqual({ ok: true, answers: { 'Qual cor?': 'Azul', 'Quais frutas?': 'Maçã, Pera' } });
  });

  it('Outro numa pergunta de uma escolha desmarca a opção; escolher a opção limpa o Outro', () => {
    const r = novoRascunho(P);
    alternar(r, P.questions[0]!, 0, 'Azul');
    escreverOutro(r, P.questions[0]!, 0, 'verde');
    expect(r.picks[0]).toEqual({ escolhas: [], outro: 'verde' });
    alternar(r, P.questions[0]!, 0, 'Vermelho');
    expect(r.picks[0]).toEqual({ escolhas: ['Vermelho'], outro: '' });
  });

  it('pede resposta para toda pergunta e ignora rótulo que não é opção', () => {
    const r = novoRascunho(P);
    alternar(r, P.questions[0]!, 0, 'Roxo');
    expect(respostaPronta(r, P.questions).ok).toBe(false);
    alternar(r, P.questions[0]!, 0, 'Azul');
    expect(respostaPronta(r, P.questions).ok).toBe(false);
    escreverOutro(r, P.questions[1]!, 1, '  kiwi ');
    expect(respostaPronta(r, P.questions)).toEqual({ ok: true, respostas: [{ escolhas: ['Azul'] }, { escolhas: [], outro: 'kiwi' }] });
  });

  it('o HTML escapa o texto da pergunta e mostra chips, botões e caixas', () => {
    const evil: PerguntaPonte = { ...P, questions: [{ question: '<img src=x onerror=1>?', header: '<b>', multiSelect: true, options: [{ label: '"a"' }] }] };
    const html = formHtml(evil, novoRascunho(evil), false);
    expect(html).not.toContain('<img');
    expect(html).toContain('class="chip">&lt;b&gt;<');
    expect(html).toContain('&lt;img');
    expect(html).toContain('type="checkbox"');
    expect(formHtml(P, novoRascunho(P), false)).toContain('class="chip">Cor<');
    expect(formHtml(P, novoRascunho(P), false)).toContain('aria-pressed="false"');
  });
});
