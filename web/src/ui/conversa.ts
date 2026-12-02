// A conversa do crachá: agrupar chamadas de ferramenta seguidas, montar o HTML de cada bloco e decidir
// se a lista rola sozinha para o fim ou mostra a pílula "nova mensagem". Funções puras (sem DOM),
// testadas em test/conversa.test.ts.

import type { ChatMessage } from '../../../shared/types.ts';
import { esc, renderMarkdown } from './markdown.ts';

export type Bloco = { tipo: 'mensagem'; msg: ChatMessage } | { tipo: 'ferramentas'; itens: ChatMessage[] };

/** Chamadas de ferramenta seguidas viram um grupo; o resto fica como está, na mesma ordem. */
export function agruparConversa(msgs: readonly ChatMessage[]): Bloco[] {
  const out: Bloco[] = [];
  for (const m of msgs) {
    if (m.role === 'tool' && m.tool) {
      const last = out[out.length - 1];
      if (last?.tipo === 'ferramentas') last.itens.push(m);
      else out.push({ tipo: 'ferramentas', itens: [m] });
    } else {
      out.push({ tipo: 'mensagem', msg: m });
    }
  }
  return out;
}

export interface ResumoFerramentas {
  total: number;
  /** nomes na ordem em que apareceram pela primeira vez, com quantas vezes cada */
  nomes: Array<{ nome: string; vezes: number }>;
  erros: number;
  rodando: number;
}

export function resumoFerramentas(itens: readonly ChatMessage[]): ResumoFerramentas {
  const r: ResumoFerramentas = { total: 0, nomes: [], erros: 0, rodando: 0 };
  for (const m of itens) {
    if (!m.tool) continue;
    r.total++;
    if (m.tool.pending) r.rodando++;
    else if (m.tool.isError) r.erros++;
    const n = r.nomes.find((x) => x.nome === m.tool!.name);
    if (n) n.vezes++;
    else r.nomes.push({ nome: m.tool.name, vezes: 1 });
  }
  return r;
}

/** "Bash ×3 · Read · Edit", cortando nos primeiros `max` nomes ("+2"). */
export function nomesResumo(r: ResumoFerramentas, max = 3): string {
  const shown = r.nomes.slice(0, max).map((n) => (n.vezes > 1 ? `${n.nome} ×${n.vezes}` : n.nome));
  const rest = r.nomes.length - shown.length;
  return shown.join(' · ') + (rest > 0 ? ` · +${rest}` : '');
}

const hora = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function ferramentaHtml(m: ChatMessage): string {
  const t = m.tool!;
  const st = t.pending ? 'rodando' : t.isError ? 'erro' : 'ok';
  const estado = t.pending ? '<span class="sr">(rodando)</span>' : t.isError ? '<span class="sr">(deu erro)</span>' : '';
  return `<details class="ferramenta ${st}"><summary><span class="nome">${esc(t.name)}</span> <span class="resumo">${esc(t.summary)}</span>${estado}</summary>${
    t.result ? `<pre>${esc(t.result)}</pre>` : t.pending ? '<p class="vazio">rodando…</p>' : ''
  }</details>`;
}

/** HTML de um bloco. Um grupo de uma ferramenta só aparece como a ficha dela, sem moldura de grupo. */
export function blocoHtml(b: Bloco): string {
  if (b.tipo === 'ferramentas') {
    if (b.itens.length === 1) return ferramentaHtml(b.itens[0]!);
    const r = resumoFerramentas(b.itens);
    const st = r.rodando ? 'rodando' : r.erros ? 'erro' : 'ok';
    const extra = r.rodando ? `<span class="selo-grupo">rodando</span>` : r.erros ? `<span class="selo-grupo">${r.erros} com erro</span>` : '';
    return `<details class="grupo-ferramentas ${st}"><summary><span class="qtd">${r.total} ferramentas</span> <span class="nomes">${esc(
      nomesResumo(r),
    )}</span>${extra}</summary><div class="itens">${b.itens.map(ferramentaHtml).join('')}</div></details>`;
  }
  const m = b.msg;
  if (m.role === 'notice') return `<p class="aviso-conversa">${esc(m.text ?? '')}</p>`;
  const quem = m.role === 'user' ? 'Você' : 'Claude';
  return `<article class="balao ${m.role}"><header><span class="quem">${quem}</span>${m.viaSala ? '<span class="via-sala">pela sala</span>' : ''}<time datetime="${new Date(m.ts).toISOString()}">${hora(
    m.ts,
  )}</time></header><div class="md">${renderMarkdown(m.text ?? '')}</div></article>`;
}

/** Folga, em px, para contar como "no fim" da conversa. */
export const FOLGA_FIM = 48;

export function pertoDoFim(scrollHeight: number, scrollTop: number, clientHeight: number, folga = FOLGA_FIM): boolean {
  return scrollHeight - scrollTop - clientHeight <= folga;
}

/** Quantos blocos do começo continuam iguais: só o que vem depois é redesenhado (e anunciado). */
export function prefixoIgual(antes: readonly string[], depois: readonly string[]): number {
  const n = Math.min(antes.length, depois.length);
  let i = 0;
  while (i < n && antes[i] === depois[i]) i++;
  return i;
}

export type Rolagem = 'fim' | 'pilula' | 'ficar';

/**
 * Depois de redesenhar a conversa:
 * - primeira leitura (abriu o crachá): vai para o fim;
 * - nada novo: fica onde está;
 * - novidade com a pessoa lendo o fim: acompanha;
 * - novidade com a pessoa lá em cima: não puxa a tela, mostra a pílula.
 */
export function decidirRolagem(o: { primeira: boolean; novidade: boolean; pertoDoFim: boolean }): Rolagem {
  if (o.primeira) return 'fim';
  if (!o.novidade) return 'ficar';
  return o.pertoDoFim ? 'fim' : 'pilula';
}
