// Pergunta com opções (AskUserQuestion) respondida pela sala: o rascunho das escolhas, a resposta
// que vai ao servidor e o HTML do formulário. As regras de validação espelham server/pergunta.ts
// (o servidor confere de novo; aqui é só para avisar antes de enviar).

import { esc } from './markdown.ts';

export interface PerguntaOpcao {
  label: string;
  description?: string;
}

export interface PerguntaItem {
  question: string;
  header: string;
  multiSelect: boolean;
  options: PerguntaOpcao[];
}

export type PerguntaStatus = 'aberta' | 'respondida' | 'entregue' | 'respondida-no-app' | 'cancelada';

export interface PerguntaPonte {
  toolUseId: string;
  questions: PerguntaItem[];
  status: PerguntaStatus;
  createdAt: number;
  answeredAt?: number;
  answers?: Record<string, string>;
}

export interface Rascunho {
  toolUseId: string;
  picks: Array<{ escolhas: string[]; outro: string }>;
}

export const MAX_OUTRO = 2000;

export function novoRascunho(p: PerguntaPonte): Rascunho {
  return { toolUseId: p.toolUseId, picks: p.questions.map(() => ({ escolhas: [], outro: '' })) };
}

/** Clique numa opção: numa pergunta de uma escolha troca a escolha (e limpa o Outro); na de várias, liga ou desliga. */
export function alternar(r: Rascunho, q: PerguntaItem, i: number, label: string): void {
  const pick = r.picks[i];
  if (!pick || !q.options.some((o) => o.label === label)) return;
  if (q.multiSelect) {
    pick.escolhas = pick.escolhas.includes(label) ? pick.escolhas.filter((l) => l !== label) : [...pick.escolhas, label];
  } else {
    pick.escolhas = pick.escolhas[0] === label ? [] : [label];
    if (pick.escolhas.length) pick.outro = '';
  }
}

/** Texto em Outro: numa pergunta de uma escolha, escrever tira a opção marcada. */
export function escreverOutro(r: Rascunho, q: PerguntaItem, i: number, text: string): void {
  const pick = r.picks[i];
  if (!pick) return;
  pick.outro = text.slice(0, MAX_OUTRO);
  if (!q.multiSelect && text.trim()) pick.escolhas = [];
}

export function respostaPronta(
  r: Rascunho,
  questions: PerguntaItem[],
): { ok: true; respostas: Array<{ escolhas: string[]; outro?: string }> } | { ok: false; erro: string } {
  const respostas: Array<{ escolhas: string[]; outro?: string }> = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]!;
    const pick = r.picks[i] ?? { escolhas: [], outro: '' };
    const outro = pick.outro.trim();
    const escolhas = q.options.map((o) => o.label).filter((l) => pick.escolhas.includes(l));
    if (!escolhas.length && !outro) return { ok: false, erro: `Responda "${q.header || q.question}"` };
    if (!q.multiSelect && escolhas.length && outro) return { ok: false, erro: `"${q.header || q.question}" aceita uma resposta só` };
    respostas.push(outro ? { escolhas, outro } : { escolhas });
  }
  return { ok: true, respostas };
}

/** O formulário da pergunta aberta. Os elementos levam data-q (índice da pergunta) e data-op. */
export function formHtml(p: PerguntaPonte, r: Rascunho, busy: boolean): string {
  const qs = p.questions
    .map((q, i) => {
      const pick = r.picks[i] ?? { escolhas: [], outro: '' };
      const name = `pq-${i}`;
      const ops = q.options
        .map((o, j) => {
          const on = pick.escolhas.includes(o.label);
          const desc = o.description ? `<small>${esc(o.description)}</small>` : '';
          if (q.multiSelect) {
            return `<label class="op multi ${on ? 'on' : ''}"><input type="checkbox" data-q="${i}" data-op="${j}" ${on ? 'checked' : ''}><span><b>${esc(o.label)}</b>${desc}</span></label>`;
          }
          return `<button type="button" class="op ${on ? 'on' : ''}" data-q="${i}" data-op="${j}" aria-pressed="${on}"><b>${esc(o.label)}</b>${desc}</button>`;
        })
        .join('');
      return `<fieldset class="pq" role="group" aria-labelledby="${name}-t">
        <legend id="${name}-t">${q.header ? `<span class="chip">${esc(q.header)}</span>` : ''}<span class="q">${esc(q.question)}</span>${
          q.multiSelect ? '<span class="varias">pode marcar várias</span>' : ''
        }</legend>
        <div class="ops">${ops}</div>
        <label class="outro"><span>Outro</span><input type="text" data-q="${i}" data-outro maxlength="${MAX_OUTRO}" value="${esc(pick.outro)}" placeholder="${
          q.options.length ? 'ou escreva sua resposta' : 'escreva sua resposta'
        }"></label>
      </fieldset>`;
    })
    .join('');
  return `<div class="pergunta-sala">
    <p class="titulo-pergunta"><strong>O Claude fez uma pergunta.</strong> Responda aqui ou no app; vale a primeira resposta.</p>
    ${qs}
    <div class="linha-envio">
      <span class="dica">A resposta entra no lugar do diálogo.</span>
      <button type="button" class="responder-pergunta primario" ${busy ? 'disabled' : ''}>Responder</button>
    </div>
  </div>`;
}

/** Como a pergunta acabou, para a linha de situação. */
export function situacao(p: PerguntaPonte): string | null {
  switch (p.status) {
    case 'respondida':
      return 'Resposta enviada. Esperando a sessão pegar…';
    case 'entregue':
      return 'Pergunta respondida pela Sala.';
    case 'respondida-no-app':
      return 'Pergunta respondida no app.';
    case 'cancelada':
      return 'O diálogo da pergunta foi fechado no app.';
    default:
      return null;
  }
}
