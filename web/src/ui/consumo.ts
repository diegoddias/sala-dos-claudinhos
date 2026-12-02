// Painel do consumo: os dois limites do plano (5 h e semana), com percentual exato e quando zeram, e o
// contexto de cada claudinho (e dos subagentes). Tokens e custo estimado ficam num bloco fechado, embaixo.
// Abre ao passar o mouse no telão (flutuante), num toque no telão ou pelo botão Consumo da barra (fixo).

import type { MedidaAgente, SessionInfo } from '../../../shared/types.ts';
import type { ConsumoResposta } from '../api.ts';
import {
  compacto, contextoDe, dolares, haQuanto, kTokens, nivelDe, numeroPtBR, pct, textoContexto, zeraPorExtenso,
  type Contexto, type Plano,
} from '../consumo.ts';
import { esc } from './markdown.ts';

export interface LinhaSessao {
  id: string;
  nome: string;
  modelo?: string;
  ctx: Contexto | null;
  agentes: MedidaAgente[];
}

/** Barra de progresso acessível; `p` null = sem medida (vazia). */
export function barraHtml(p: number | null, rotulo: string): string {
  const v = p === null ? null : Math.max(0, Math.min(100, p));
  return `<div class="barra-consumo ${p === null ? 'vazia' : `nivel-${nivelDe(p)}`}" role="progressbar" aria-label="${esc(rotulo)}" aria-valuemin="0" aria-valuemax="100"${
    v === null ? ' aria-valuetext="sem medida"' : ` aria-valuenow="${Math.round(v)}" aria-valuetext="${pct(p!)}"`
  }><span style="width:${v ?? 0}%"></span></div>`;
}

/** Os dois limites do plano. */
export function planoHtml(plano: Plano | null, agora: number): string {
  const janelas = [
    ['Sessão (5 h)', 'Janela de 5 horas', plano?.cinco],
    ['Semana', 'Janela semanal', plano?.semana],
  ] as const;
  let html = '';
  for (const [rot, aria, j] of janelas) {
    const p = j ? j.percentUsed : null;
    const z = j ? zeraPorExtenso(j.resetsAt, agora) : null;
    html += `<div class="limite"><div class="limite-linha"><span class="rotulo">${rot}</span><span class="valor ${p === null ? '' : `nivel-${nivelDe(p)}`}">${
      p === null ? '—' : pct(p)
    }</span></div>${barraHtml(p, aria)}<p class="zera">${z ? `zera ${esc(z)}` : p === null ? '&nbsp;' : 'sem hora para zerar'}</p></div>`;
  }
  html += plano
    ? `<p class="medido">Medido ${esc(haQuanto(plano.em, agora))}. Os limites são da conta: vale a medida mais nova entre as conversas.</p>`
    : '<p class="medido">Sem medida ainda. Rode <code>/reload-plugins</code> numa conversa da sala: a ponte nova manda os limites na hora e depois de cada resposta.</p>';
  return html;
}

function agenteHtml(a: MedidaAgente): string {
  const nome = a.descricao || a.tipo || 'subagente';
  const txt = a.pct !== undefined && a.total ? `${kTokens(a.used)} / ${kTokens(a.total)} · ${pct(a.pct)}` : `~${numeroPtBR(a.used)} tokens`;
  return `<li><span class="ag-nome" title="${esc(nome)}">${esc(nome)}</span>${a.pct !== undefined ? barraHtml(a.pct, `Contexto de ${nome}`) : ''}<span class="ag-ctx">${esc(txt)}${
    a.model && !a.pct ? ` <small>${esc(a.model)}</small>` : ''
  }</span></li>`;
}

/** O contexto de cada claudinho, mais cheio primeiro. */
export function contextosHtml(linhas: LinhaSessao[]): string {
  if (!linhas.length) return '<p class="vazio">Nenhum claudinho na sala.</p>';
  const ord = [...linhas].sort((a, b) => (b.ctx?.pct ?? -1) - (a.ctx?.pct ?? -1) || (b.ctx?.usado ?? 0) - (a.ctx?.usado ?? 0));
  return `<ul class="contextos">${ord
    .map((l) => {
      const c = l.ctx;
      const barra = c?.pct !== undefined ? barraHtml(c.pct, `Contexto de ${l.nome}`) : '';
      const txt = c ? textoContexto(c) + (c.fonte === 'transcript' ? ' (estimativa)' : '') : 'contexto sem medida';
      const ag = l.agentes.length ? `<ul class="ctx-agentes" aria-label="Subagentes de ${esc(l.nome)}">${l.agentes.map(agenteHtml).join('')}</ul>` : '';
      return `<li><div class="ctx-topo"><strong>${esc(l.nome)}</strong>${l.modelo ? `<small>${esc(l.modelo)}</small>` : ''}</div>${barra}<p class="ctx-texto">${esc(txt)}</p>${ag}</li>`;
    })
    .join('')}</ul>`;
}

/** Bloco secundário: tokens de hoje (lidos dos transcripts) e o custo estimado. */
export function tokensHtml(r: ConsumoResposta | null, nomes: Map<string, string>, erro?: string): string {
  if (erro) return `<p class="vazio">Não deu para ler os tokens: ${esc(erro)}.</p>`;
  if (!r) return '<p class="vazio">Lendo…</p>';
  if (!r.sessoes.length) return '<p class="vazio">Nada lido ainda.</p>';
  const tot = (u: { entrada: number; saida: number; cacheEscrita: number; cacheLeitura: number }) => u.entrada + u.saida + u.cacheEscrita + u.cacheLeitura;
  let custo = 0;
  let temCusto = false;
  const linhas = r.sessoes
    .map((d) => {
      if (d.custoHoje !== undefined) {
        custo += d.custoHoje;
        temCusto = true;
      }
      const h = d.hoje;
      const subs = d.subagentes.filter((s) => tot(s.hoje) > 0);
      return `<tr><th scope="row">${esc(nomes.get(d.sessionId) ?? d.sessionId.slice(0, 8))}${d.parcial ? ' <small>(parcial)</small>' : ''}</th><td>${compacto(h.entrada)}</td><td>${compacto(
        h.saida,
      )}</td><td>${compacto(h.cacheEscrita + h.cacheLeitura)}</td><td>${compacto(tot(h))}</td></tr>${subs
        .map(
          (s) =>
            `<tr class="sub"><th scope="row">↳ ${esc(s.descricao ?? s.tipo ?? s.agentId)}</th><td>${compacto(s.hoje.entrada)}</td><td>${compacto(s.hoje.saida)}</td><td>${compacto(
              s.hoje.cacheEscrita + s.hoje.cacheLeitura,
            )}</td><td>${compacto(tot(s.hoje))}</td></tr>`,
        )
        .join('')}`;
    })
    .join('');
  const modelos = new Map<string, number>();
  for (const d of r.sessoes) for (const m of d.porModelo) modelos.set(m.modelo, (modelos.get(m.modelo) ?? 0) + tot(m.hoje));
  const porModelo = [...modelos.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return `<table class="tokens"><thead><tr><th scope="col">Hoje</th><th scope="col">entrada</th><th scope="col">saída</th><th scope="col">cache</th><th scope="col">total</th></tr></thead><tbody>${linhas}</tbody></table>${
    porModelo.length ? `<p class="por-modelo">Por modelo: ${porModelo.map(([m, v]) => `${esc(m)} ${compacto(v)}`).join(' · ')}</p>` : ''
  }${
    temCusto
      ? `<p class="custo">≈ ${dolares(custo)} hoje, <strong>estimativa</strong> pelos preços da API de ${esc(r.precos.data.split('-').reverse().join('/'))}. Não é fatura: a assinatura não cobra por token.</p>`
      : ''
  }<p class="nota">Cache = escrito + lido. Os subagentes entram no total da conversa.</p>`;
}

export interface DadosPainel {
  plano: Plano | null;
  linhas: LinhaSessao[];
  nomes: Map<string, string>;
  agora: number;
}

/** Linhas do painel a partir das sessões. */
export function linhasDe(sessions: SessionInfo[], nome: (s: SessionInfo) => string): LinhaSessao[] {
  return sessions.map((s) => ({ id: s.id, nome: nome(s), modelo: s.medida?.model, ctx: contextoDe(s), agentes: s.medida?.agentes ?? [] }));
}

export class ConsumoPainel {
  private el: HTMLElement;
  /** 'flutuante': mouse em cima do telão; 'fixo': aberto por toque, clique ou teclado */
  modo: 'fechado' | 'flutuante' | 'fixo' = 'fechado';
  private dados: DadosPainel | null = null;
  private tokens: ConsumoResposta | null = null;
  private tokensErro: string | undefined;
  private tokensEm = 0;
  private timer: number | null = null;
  private voltaFoco: HTMLElement | null = null;
  private sig = '';
  /** a demonstração não tem servidor: os tokens vêm daqui */
  demoTokens: (() => ConsumoResposta) | null = null;

  private buscar: () => Promise<ConsumoResposta>;

  constructor(el: HTMLElement, buscar: () => Promise<ConsumoResposta>) {
    this.el = el;
    this.buscar = buscar;
    el.innerHTML = `<div class="consumo-topo"><h2 id="consumo-titulo">Consumo</h2><button type="button" class="fechar">Fechar ✕</button></div>
      <section class="consumo-plano" aria-label="Limites do plano"></section>
      <section class="consumo-contextos" aria-labelledby="consumo-ctx-titulo"><h3 id="consumo-ctx-titulo">Contexto de cada claudinho</h3><div class="corpo"></div></section>
      <details class="consumo-tokens"><summary>Tokens de hoje e custo estimado</summary><div class="corpo"></div></details>`;
    el.querySelector('.fechar')!.addEventListener('click', () => this.fechar());
    el.querySelector('details')!.addEventListener('toggle', () => this.carregarTokens());
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.fechar();
      }
    });
    document.addEventListener('pointerdown', (ev) => {
      if (this.modo === 'fixo' && !el.contains(ev.target as Node) && !(ev.target as HTMLElement)?.closest?.('#botao-consumo')) {
        // um toque no telão é tratado por quem chama (reabre no lugar)
        if ((ev.target as HTMLElement)?.id !== 'sala') this.fechar();
      }
    });
  }

  get aberto(): boolean {
    return this.modo !== 'fechado';
  }

  atualizar(d: DadosPainel): void {
    this.dados = d;
    if (this.aberto) this.render();
  }

  /** Mouse em cima do telão: aparece perto dele (px CSS), sem roubar o foco. */
  flutuar(ancora: { x: number; y: number; w: number; h: number }): void {
    if (this.modo === 'fixo') return;
    this.modo = 'flutuante';
    this.el.classList.add('flutuante');
    this.el.removeAttribute('role');
    this.posicionar(ancora);
    this.mostrar();
  }

  /** Saiu de cima do telão. */
  soltar(): void {
    if (this.modo === 'flutuante') this.esconder();
  }

  /** Aberto de vez (toque, clique ou teclado): foco no painel, Esc fecha. */
  fixar(ancora: { x: number; y: number; w: number; h: number } | null): void {
    if (this.modo !== 'fixo') this.voltaFoco = document.activeElement as HTMLElement | null;
    this.modo = 'fixo';
    this.el.classList.remove('flutuante');
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-labelledby', 'consumo-titulo');
    this.posicionar(ancora);
    this.mostrar();
    this.el.querySelector<HTMLButtonElement>('.fechar')!.focus({ preventScroll: true });
    document.getElementById('botao-consumo')?.setAttribute('aria-expanded', 'true');
  }

  fechar(): void {
    if (!this.aberto) return;
    const fixo = this.modo === 'fixo';
    this.esconder();
    document.getElementById('botao-consumo')?.setAttribute('aria-expanded', 'false');
    const back = this.voltaFoco;
    this.voltaFoco = null;
    if (fixo && back?.isConnected) back.focus({ preventScroll: true });
  }

  private mostrar(): void {
    this.sig = '';
    this.render();
    this.el.hidden = false;
    if (!this.timer) this.timer = window.setInterval(() => this.render(), 15_000);
  }

  private esconder(): void {
    this.modo = 'fechado';
    this.el.hidden = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private posicionar(a: { x: number; y: number; w: number; h: number } | null): void {
    const s = this.el.style;
    if (!a || window.innerWidth < 600) {
      // celular ou sem telão: no rodapé, acima da barra (o CSS cuida)
      s.left = s.top = s.right = '';
      this.el.classList.add('ancorado-baixo');
      const bar = document.querySelector('.barra')?.getBoundingClientRect();
      s.bottom = bar ? `${Math.round(window.innerHeight - bar.top + 8)}px` : '';
      return;
    }
    this.el.classList.remove('ancorado-baixo');
    s.bottom = '';
    const w = Math.min(380, window.innerWidth - 16);
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(a.x + a.w / 2 - w / 2)));
    s.left = `${left}px`;
    s.top = `${Math.round(a.y + a.h + 8)}px`;
    s.right = '';
  }

  private carregarTokens(): void {
    const det = this.el.querySelector('details') as HTMLDetailsElement;
    if (!det.open || Date.now() - this.tokensEm < 10_000) return;
    this.tokensEm = Date.now();
    if (this.demoTokens) {
      this.tokens = this.demoTokens();
      this.render();
      return;
    }
    this.buscar().then(
      (r) => {
        this.tokens = r;
        this.tokensErro = undefined;
        this.render();
      },
      (err) => {
        this.tokensErro = (err as Error).message;
        this.render();
      },
    );
  }

  private render(): void {
    const d = this.dados;
    if (!d) return;
    const agora = Date.now();
    const plano = planoHtml(d.plano, agora);
    const ctx = contextosHtml(d.linhas);
    const tok = tokensHtml(this.tokens, d.nomes, this.tokensErro);
    const sig = plano + ctx + tok;
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.querySelector('.consumo-plano')!.innerHTML = plano;
    this.el.querySelector('.consumo-contextos .corpo')!.innerHTML = ctx;
    this.el.querySelector('.consumo-tokens .corpo')!.innerHTML = tok;
    this.carregarTokens();
  }
}
