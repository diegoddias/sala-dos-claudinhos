// "Chamar uma conversa para a sala": um diálogo com as conversas deste PC que ainda não estão na
// sala (título, pasta e quando mexeu), um filtro, um nome curto opcional e o botão de chamar.
// A aba "Conversa nova" é só o lugar, desabilitada, para quem for implementar criar conversa nova.
// Também mora aqui o texto da confirmação de "Tirar da sala", usada no crachá.

import type { CandidataSala } from '../../../shared/ponte-lista.ts';
import { MAX_NOME, PERIODOS_CANDIDATAS } from '../../../shared/ponte-lista.ts';
import { esc } from './markdown.ts';
import { NovaAba, type EstadoNovaSala, type NovaDeps } from './nova.ts';

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Filtra por título ou pasta, sem diferenciar maiúsculas nem acentos; todas as palavras precisam aparecer. */
export function filtrarCandidatas(list: readonly CandidataSala[], termo: string, periodoMs: number | null = null, agora = Date.now()): CandidataSala[] {
  const palavras = fold(termo).split(/\s+/).filter(Boolean);
  const noPeriodo = periodoMs === null ? list : list.filter((c) => agora - c.lastActivity <= periodoMs);
  if (!palavras.length) return [...noPeriodo];
  return noPeriodo.filter((c) => {
    const alvo = fold(`${c.titulo} ${c.cwd ?? ''}`);
    return palavras.every((p) => alvo.includes(p));
  });
}

/** Há quanto tempo a conversa teve atividade, curto. */
export function haQuantoTempo(ts: number, agora: number): string {
  const min = Math.max(0, Math.round((agora - ts) / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

/** As duas últimas pastas do caminho (o resto vai no title). */
export function pastaCurta(cwd: string | undefined): string {
  if (!cwd) return 'pasta desconhecida';
  const partes = cwd.split(/[\\/]/).filter(Boolean);
  return partes.length <= 2 ? cwd : `…/${partes.slice(-2).join('/')}`;
}

export function candidatasHtml(list: readonly CandidataSala[], selecionada: string | null, agora: number): string {
  return list
    .map((c) => {
      const pasta = pastaCurta(c.cwd);
      return `<li><label class="candidata"><input type="radio" name="candidata" value="${esc(c.id)}"${c.id === selecionada ? ' checked' : ''}>
        <span class="c-titulo">${esc(c.titulo)}</span>
        <span class="c-linha"><span class="c-pasta mono" title="${esc(c.cwd ?? '')}">${esc(pasta)}</span><span class="c-quando">${esc(haQuantoTempo(c.lastActivity, agora))}</span></span>
      </label></li>`;
    })
    .join('');
}

/** A frase do estado da lista (vazia, filtrada, lendo, erro). Vazio = há lista para mostrar. */
export function estadoDaLista(total: number, visiveis: number, filtro: string, periodo = ''): string {
  if (!total) return 'Todas as conversas deste PC já estão na sala.';
  if (!visiveis) {
    if (!filtro.trim()) return `Nenhuma conversa fora da sala em ${periodo || 'todo o período'}.`;
    return `Nenhuma conversa com “${filtro.trim()}”${periodo ? ` em ${periodo}` : ''}.`;
  }
  return `${visiveis} ${visiveis === 1 ? 'conversa' : 'conversas'} fora da sala${filtro.trim() ? ' com esse filtro' : ''}.`;
}

/** Aviso depois de chamar. */
export function avisoChamada(rotulo: string): string {
  return `“${rotulo}” foi chamada. Aparece na sala em alguns segundos, quando a ponte dela responder.`;
}

/** A pergunta da confirmação de "Tirar da sala", no crachá. */
export function perguntaTirar(rotulo: string): string {
  return `Tirar “${rotulo}” da sala? A conversa segue no Claude; só deixa de aparecer aqui.`;
}

export interface ChamarDeps {
  buscar: () => Promise<CandidataSala[]>;
  chamar: (id: string, nome: string | undefined) => Promise<void>;
  /** depois de chamar (o diálogo já fechou) */
  chamou: (rotulo: string) => void;
  /** a aba "Conversa nova" */
  nova: Omit<NovaDeps, 'fechar'>;
}

const FOCAVEL = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export class ChamarPainel {
  private el: HTMLElement;
  private deps: ChamarDeps;
  private lista: CandidataSala[] = [];
  private lendo = false;
  private erroLeitura = '';
  private selecionada: string | null = null;
  private filtro = '';
  private periodo = PERIODOS_CANDIDATAS[0].id;
  private enviando = false;
  private voltaFoco: HTMLElement | null = null;
  private nova: NovaAba | null = null;
  private aba: 'lista' | 'nova' = 'lista';

  constructor(el: HTMLElement, deps: ChamarDeps) {
    this.el = el;
    this.deps = deps;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.fechar();
      } else if (e.key === 'Tab') this.prenderTab(e);
    });
    // clique no fundo fecha (só se começou no fundo)
    let noFundo = false;
    el.addEventListener('pointerdown', (e) => {
      noFundo = e.target === el;
    });
    el.addEventListener('click', (e) => {
      if (e.target === el && noFundo) this.fechar();
      noFundo = false;
    });
  }

  get aberto(): boolean {
    return !this.el.hidden;
  }

  abrir(): void {
    if (this.aberto) return;
    const ativo = document.activeElement;
    this.voltaFoco = ativo instanceof HTMLElement && ativo !== document.body ? ativo : null;
    this.selecionada = null;
    this.filtro = '';
    this.periodo = PERIODOS_CANDIDATAS[0].id;
    this.enviando = false;
    this.montar();
    this.el.hidden = false;
    document.getElementById('botao-chamar')?.setAttribute('aria-expanded', 'true');
    this.mostrarAba('lista', true);
    void this.carregar();
    // uma espera de conversa nova em andamento abre direto na aba dela
    void this.nova!.iniciar().then((e) => {
      if (e.pedido && this.aberto && this.aba === 'lista' && !this.filtro) this.mostrarAba('nova', true);
    });
  }

  /** O estado da conversa nova mudou (evento do servidor). */
  novaMudou(e: EstadoNovaSala): void {
    if (this.aberto) this.nova?.aplicar(e);
  }

  /** Troca de aba (clique ou setas); `focar` põe o foco no primeiro campo dela. */
  private mostrarAba(aba: 'lista' | 'nova', focar: boolean): void {
    this.aba = aba;
    for (const [nome, sel] of [['lista', 'lista'], ['nova', 'nova']] as const) {
      const tab = this.el.querySelector<HTMLElement>(`#chamar-aba-${sel}`)!;
      const painel = this.el.querySelector<HTMLElement>(`#chamar-painel-${sel}`)!;
      const ativa = nome === aba;
      tab.setAttribute('aria-selected', String(ativa));
      tab.tabIndex = ativa ? 0 : -1;
      painel.hidden = !ativa;
    }
    if (!focar) return;
    if (aba === 'lista') this.el.querySelector<HTMLInputElement>('[name=filtro]')!.focus();
    else this.nova!.focar();
  }

  fechar(): void {
    if (!this.aberto) return;
    this.nova?.parar();
    this.el.hidden = true;
    document.getElementById('botao-chamar')?.setAttribute('aria-expanded', 'false');
    const volta = this.voltaFoco ?? document.getElementById('botao-chamar');
    this.voltaFoco = null;
    if (volta?.isConnected) volta.focus({ preventScroll: true });
  }

  private async carregar(): Promise<void> {
    this.lendo = true;
    this.erroLeitura = '';
    this.renderLista();
    try {
      this.lista = await this.deps.buscar();
    } catch (err) {
      this.lista = [];
      this.erroLeitura = (err as Error).message;
    }
    this.lendo = false;
    if (this.selecionada && !this.lista.some((c) => c.id === this.selecionada)) this.selecionada = null;
    if (this.aberto) this.renderLista();
  }

  private montar(): void {
    this.el.innerHTML = `
      <div class="painel painel-chamar" role="dialog" aria-modal="true" aria-labelledby="chamar-titulo">
        <header>
          <h2 id="chamar-titulo">Chamar uma conversa</h2>
          <button type="button" class="fechar">Fechar ✕</button>
        </header>
        <div class="chamar-abas" role="tablist" aria-label="De onde vem a conversa">
          <button type="button" role="tab" id="chamar-aba-lista" aria-selected="true" aria-controls="chamar-painel-lista">Conversa deste PC</button>
          <button type="button" role="tab" id="chamar-aba-nova" aria-selected="false" aria-controls="chamar-painel-nova" tabindex="-1">Conversa nova</button>
        </div>
        <form class="chamar-corpo" id="chamar-painel-lista" role="tabpanel" aria-labelledby="chamar-aba-lista" novalidate>
          <label class="campo">
            <span>Filtrar</span>
            <input type="search" name="filtro" placeholder="Título ou pasta" autocomplete="off" aria-describedby="chamar-estado">
          </label>
          <fieldset class="periodo">
            <legend>Atividade nas últimas</legend>
            <div class="periodo-opcoes">${PERIODOS_CANDIDATAS.map(
              (o, i) => `<label><input type="radio" name="periodo" value="${o.id}"${i === 0 ? ' checked' : ''}><span>${esc(o.rotulo)}</span></label>`,
            ).join('')}</div>
          </fieldset>
          <p class="chamar-estado" id="chamar-estado" role="status" aria-live="polite"></p>
          <div class="candidatas-caixa" role="radiogroup" aria-label="Conversas deste PC que ainda não estão na sala">
            <ul class="candidatas"></ul>
          </div>
          <label class="campo">
            <span>Nome curto <small>(opcional)</small></span>
            <input type="text" name="nome" maxlength="${MAX_NOME}" autocomplete="off" placeholder="Como aparece no crachá" aria-describedby="chamar-conta">
            <small class="conta" id="chamar-conta">até ${MAX_NOME} letras</small>
          </label>
          <p class="chamar-erro" role="alert" hidden></p>
          <footer class="chamar-acoes">
            <button type="button" class="cancelar">Cancelar</button>
            <button type="submit" class="primario chamar-ok" disabled>Chamar para a sala</button>
          </footer>
        </form>
        <div class="chamar-corpo" id="chamar-painel-nova" role="tabpanel" aria-labelledby="chamar-aba-nova" hidden></div>
      </div>`;
    const q = <T extends HTMLElement>(sel: string) => this.el.querySelector<T>(sel)!;
    q('.fechar').addEventListener('click', () => this.fechar());
    this.nova = new NovaAba(q('#chamar-painel-nova'), { ...this.deps.nova, fechar: () => this.fechar() });
    const abas = [q<HTMLButtonElement>('#chamar-aba-lista'), q<HTMLButtonElement>('#chamar-aba-nova')];
    abas[0].addEventListener('click', () => this.mostrarAba('lista', false));
    abas[1].addEventListener('click', () => this.mostrarAba('nova', false));
    q('.chamar-abas').addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
      e.preventDefault();
      const prox = k === 'Home' ? 'lista' : k === 'End' ? 'nova' : this.aba === 'lista' ? 'nova' : 'lista';
      this.mostrarAba(prox, false);
      abas[prox === 'lista' ? 0 : 1].focus();
    });
    q('.cancelar').addEventListener('click', () => this.fechar());
    const filtro = q<HTMLInputElement>('[name=filtro]');
    filtro.addEventListener('input', () => {
      this.filtro = filtro.value;
      this.renderLista();
    });
    // Enter no filtro não envia o formulário
    filtro.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault();
    });
    q('.periodo').addEventListener('change', (e) => {
      const r = e.target as HTMLInputElement;
      if (r.name !== 'periodo') return;
      this.periodo = r.value;
      this.renderLista();
    });
    const nome = q<HTMLInputElement>('[name=nome]');
    nome.addEventListener('input', () => {
      q('.conta').textContent = nome.value.length ? `${nome.value.length}/${MAX_NOME}` : `até ${MAX_NOME} letras`;
    });
    q('.candidatas').addEventListener('change', (e) => {
      const r = e.target as HTMLInputElement;
      if (r.name === 'candidata') {
        this.selecionada = r.value;
        this.atualizarBotao();
      }
    });
    q<HTMLFormElement>('form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.enviar();
    });
  }

  private visiveis(): CandidataSala[] {
    return filtrarCandidatas(this.lista, this.filtro, this.periodoAtual().ms);
  }

  private periodoAtual(): (typeof PERIODOS_CANDIDATAS)[number] {
    return PERIODOS_CANDIDATAS.find((o) => o.id === this.periodo) ?? PERIODOS_CANDIDATAS[0];
  }

  private renderLista(): void {
    const ul = this.el.querySelector<HTMLElement>('.candidatas');
    const estado = this.el.querySelector<HTMLElement>('.chamar-estado');
    if (!ul || !estado) return;
    if (this.lendo) {
      ul.innerHTML = '';
      estado.textContent = 'Lendo as conversas deste PC…';
    } else if (this.erroLeitura) {
      ul.innerHTML = '';
      estado.textContent = `Não deu para ler as conversas: ${this.erroLeitura}.`;
    } else {
      const vis = this.visiveis();
      ul.innerHTML = candidatasHtml(vis, this.selecionada, Date.now());
      const per = this.periodoAtual();
      estado.textContent = estadoDaLista(this.lista.length, vis.length, this.filtro, per.ms === null ? 'todo o período' : per.rotulo);
    }
    this.atualizarBotao();
  }

  private atualizarBotao(): void {
    const ok = this.el.querySelector<HTMLButtonElement>('.chamar-ok');
    if (!ok) return;
    const visivel = !!this.selecionada && this.visiveis().some((c) => c.id === this.selecionada);
    ok.disabled = this.enviando || this.lendo || !visivel;
    ok.textContent = this.enviando ? 'Chamando…' : 'Chamar para a sala';
  }

  private mostrarErro(msg: string): void {
    const p = this.el.querySelector<HTMLElement>('.chamar-erro');
    if (!p) return;
    p.textContent = msg;
    p.hidden = !msg;
  }

  private async enviar(): Promise<void> {
    const id = this.selecionada;
    const c = id ? this.lista.find((x) => x.id === id) : undefined;
    if (!c || this.enviando) return;
    const nome = this.el.querySelector<HTMLInputElement>('[name=nome]')!.value.trim() || undefined;
    this.enviando = true;
    this.mostrarErro('');
    this.atualizarBotao();
    try {
      await this.deps.chamar(c.id, nome);
      this.enviando = false;
      this.fechar();
      this.deps.chamou(nome ?? c.titulo);
    } catch (err) {
      this.enviando = false;
      this.mostrarErro(`Não chamei: ${(err as Error).message}.`);
      this.atualizarBotao();
      // a lista pode ter mudado por fora (CLI, outra aba)
      void this.carregar();
    }
  }

  private prenderTab(e: KeyboardEvent): void {
    const dialogo = this.el.querySelector<HTMLElement>('[role=dialog]');
    if (!dialogo) return;
    // só o que está à vista; num grupo de rádios só o marcado (ou o primeiro) entra no Tab
    const visivel = (x: HTMLElement) => x.offsetParent !== null || x === document.activeElement;
    const radios = [...dialogo.querySelectorAll<HTMLInputElement>('input[type=radio]')].filter(visivel);
    const daVez = new Set<HTMLElement>();
    for (const nome of new Set(radios.map((r) => r.name))) {
      const grupo = radios.filter((r) => r.name === nome);
      daVez.add(grupo.find((r) => r.checked) ?? grupo[0]);
    }
    const lista = [...dialogo.querySelectorAll<HTMLElement>(FOCAVEL)].filter(
      (x) => visivel(x) && x.getAttribute('tabindex') !== '-1' && ((x as HTMLInputElement).type !== 'radio' || daVez.has(x)),
    );
    if (!lista.length) return;
    const primeiro = lista[0];
    const ultimo = lista[lista.length - 1];
    const ativo = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (ativo === primeiro || !dialogo.contains(ativo))) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && (ativo === ultimo || !dialogo.contains(ativo))) {
      e.preventDefault();
      primeiro.focus();
    }
  }
}
