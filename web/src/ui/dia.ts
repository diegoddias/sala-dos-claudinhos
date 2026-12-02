// Painel do Claude do dia: o critério de hoje, o ranking de todos nele e os outros números de cada um,
// com as medalhas do dia. Abre ao passar o mouse no quadro de ponto (flutuante), num toque no quadro ou
// pelo botão "Do dia" da barra (fixo), como o painel do consumo.

import { CRITERIOS, conquistasDe, ranking, tempoCurto, valorPorExtenso, type Concorrente, type Criterio } from '../dia.ts';
import { esc } from './markdown.ts';

export interface DadosDia {
  criterio: Criterio;
  lista: Concorrente[];
  /** algum número pode estar abaixo do real (leitura parcial do transcript) */
  parcial: boolean;
  /** ainda sem resposta do servidor */
  carregando: boolean;
  erro?: string;
}

/** Os outros números de um claudinho (os que não são o critério do dia). */
export function outrosNumeros(c: Concorrente, criterio: Criterio): string {
  const partes: string[] = [];
  for (const k of CRITERIOS) {
    if (k.id === criterio.id) continue;
    if (k.id === 'lida') partes.push(`${tempoCurto(c.n.ativoMs)} na lida`);
    else if (k.id === 'bravo') partes.push(`bravo ${c.n.bravo}×`);
    else partes.push(valorPorExtenso(k, c.n));
  }
  return partes.join(' · ');
}

/** O miolo do painel (testado à parte). */
export function diaHtml(d: DadosDia): string {
  const topo = `<p class="dia-criterio">Critério de hoje: <strong>${esc(d.criterio.titulo)}</strong></p>`;
  if (d.erro) return `${topo}<p class="vazio">Não deu para ler os números de hoje: ${esc(d.erro)}.</p>`;
  if (d.carregando) return `${topo}<p class="vazio">Lendo…</p>`;
  const r = ranking(d.lista, d.criterio);
  if (!r.length || d.criterio.valor(r[0].n) <= 0) {
    return `${topo}<p class="vazio">Ninguém trabalhou ainda hoje.</p>${r.length ? listaHtml(r, d.criterio, false) : ''}`;
  }
  return `${topo}${listaHtml(r, d.criterio, true)}<p class="nota">Empate: ganha quem chegou primeiro. Tudo zera à meia-noite.${
    d.parcial ? ' Algum número pode estar abaixo do real: o começo do dia não foi lido.' : ''
  }</p>`;
}

function listaHtml(r: Concorrente[], c: Criterio, comVencedor: boolean): string {
  return `<ol class="ranking-dia">${r
    .map((x, i) => {
      const venceu = comVencedor && i === 0;
      const medalhas = conquistasDe(x.n);
      return `<li${venceu ? ' class="vencedor"' : ''}><span class="pos" aria-hidden="true">${venceu ? '♛' : `${i + 1}º`}</span><div class="dia-quem"><strong>${esc(x.nome)}</strong>${
        venceu ? ' <span class="sr">(Claude do dia)</span>' : ''
      }<span class="dia-valor">${esc(valorPorExtenso(c, x.n))}</span></div><small>${esc(outrosNumeros(x, c))}</small>${
        medalhas.length ? `<small class="dia-medalhas">${medalhas.map((m) => `<span title="${esc(m.descricao)}">${esc(m.nome)}</span>`).join(' · ')}</small>` : ''
      }</li>`;
    })
    .join('')}</ol>`;
}

type Ancora = { x: number; y: number; w: number; h: number };

export class DiaPainel {
  private el: HTMLElement;
  modo: 'fechado' | 'flutuante' | 'fixo' = 'fechado';
  private dados: DadosDia | null = null;
  private voltaFoco: HTMLElement | null = null;
  private sig = '';
  /** chamado ao abrir (para buscar números frescos) */
  onAbrir: () => void = () => {};

  constructor(el: HTMLElement) {
    this.el = el;
    el.innerHTML = `<div class="consumo-topo"><h2 id="dia-titulo">Claude do dia</h2><button type="button" class="fechar">Fechar ✕</button></div><div class="corpo"></div>`;
    el.querySelector('.fechar')!.addEventListener('click', () => this.fechar());
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.fechar();
      }
    });
    document.addEventListener('pointerdown', (ev) => {
      const alvo = ev.target as HTMLElement | null;
      if (this.modo === 'fixo' && !el.contains(alvo) && !alvo?.closest?.('#botao-dia') && alvo?.id !== 'sala') this.fechar();
    });
  }

  get aberto(): boolean {
    return this.modo !== 'fechado';
  }

  atualizar(d: DadosDia): void {
    this.dados = d;
    if (this.aberto) this.render();
  }

  /** Mouse em cima do quadro: aparece perto dele, sem roubar o foco. */
  flutuar(a: Ancora): void {
    if (this.modo === 'fixo') return;
    this.modo = 'flutuante';
    this.el.classList.add('flutuante');
    this.el.removeAttribute('role');
    this.mostrar(a);
  }

  soltar(): void {
    if (this.modo === 'flutuante') this.esconder();
  }

  fixar(a: Ancora | null): void {
    if (this.modo !== 'fixo') this.voltaFoco = document.activeElement as HTMLElement | null;
    this.modo = 'fixo';
    this.el.classList.remove('flutuante');
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-labelledby', 'dia-titulo');
    this.mostrar(a);
    this.el.querySelector<HTMLButtonElement>('.fechar')!.focus({ preventScroll: true });
    document.getElementById('botao-dia')?.setAttribute('aria-expanded', 'true');
  }

  fechar(): void {
    if (!this.aberto) return;
    const fixo = this.modo === 'fixo';
    this.esconder();
    document.getElementById('botao-dia')?.setAttribute('aria-expanded', 'false');
    const back = this.voltaFoco;
    this.voltaFoco = null;
    if (fixo && back?.isConnected) back.focus({ preventScroll: true });
  }

  private mostrar(a: Ancora | null): void {
    this.posicionar(a);
    this.sig = '';
    this.render();
    this.el.hidden = false;
    this.onAbrir();
  }

  private esconder(): void {
    this.modo = 'fechado';
    this.el.hidden = true;
  }

  private posicionar(a: Ancora | null): void {
    const s = this.el.style;
    if (!a || window.innerWidth < 600) {
      s.left = s.top = s.right = '';
      this.el.classList.add('ancorado-baixo');
      const bar = document.querySelector('.barra')?.getBoundingClientRect();
      s.bottom = bar ? `${Math.round(window.innerHeight - bar.top + 8)}px` : '';
      return;
    }
    this.el.classList.remove('ancorado-baixo');
    s.bottom = '';
    const w = Math.min(380, window.innerWidth - 16);
    s.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(a.x + a.w / 2 - w / 2)))}px`;
    s.top = `${Math.round(a.y + a.h + 8)}px`;
    s.right = '';
  }

  private render(): void {
    const d = this.dados;
    if (!d) return;
    const html = diaHtml(d);
    if (html === this.sig) return;
    this.sig = html;
    this.el.querySelector('.corpo')!.innerHTML = html;
  }
}
