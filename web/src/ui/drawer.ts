// Crachá da sessão numa janela no meio da tela (era uma gaveta lateral; o nome da classe ficou):
// o crachá, o contexto de código, a conversa e a caixa de resposta. Diálogo modal: Esc, clique no
// fundo ou Fechar fecham; o foco fica preso dentro e volta para onde estava ao fechar.

import type { ChatMessage, SessionInfo, SubagentInfo } from '../../../shared/types.ts';
import { api, HAS_TOKEN, type AgenteSala, type PonteEstado, type PonteResumo } from '../api.ts';
import { portrait } from '../sprites.ts';
import { medalha } from '../enfeites.ts';
import type { Conquista } from '../dia.ts';
import { esc } from './markdown.ts';
import { pixelText } from './pixeltext.ts';
import { toast } from './toast.ts';
import { ReplySender, replyKeyAction } from './reply-keys.ts';
import { JanelaMovel } from './movable.ts';
import { alternar, escreverOutro, formHtml, novoRascunho, respostaPronta, situacao, type Rascunho } from './pergunta.ts';
import { ACCEPT, Anexos } from './anexos.ts';
import { filtrar, inserirComando, listaHtml, type ComandoSala } from './comandos.ts';
import { sessaoOcupada, situacaoResposta } from './entrega.ts';
import { agruparConversa, blocoHtml, decidirRolagem, pertoDoFim, prefixoIgual } from './conversa.ts';
import { ESCOLHA_PADRAO, ESFORCOS, MODELOS, abreNaPagina, anexosHtml, chipsDaEscolha, escolhaParaEnvio, linhaModelo, type EscolhaSala } from './escolha.ts';
import { DEMO_N, demoConversa, demoPonte } from '../demo.ts';
import { P } from '../palette.ts';
import { compacto, contextoDe, dolares, pct, textoContexto, textoPlano, kTokens, numeroPtBR, type Plano } from '../consumo.ts';
import { barraHtml } from './consumo.ts';
import { perguntaTirar } from './chamar.ts';
import { MAX_NOME } from '../../../shared/ponte-lista.ts';

const STAMP: Record<SessionInfo['state'], { text: string; color: string; ink: string }> = {
  TRABALHANDO: { text: 'NA LIDA', color: P.mint, ink: P.ink },
  DUVIDA: { text: 'COM DÚVIDA', color: P.mustard, ink: P.ink },
  PARADO: { text: 'DE FOLGA', color: P.gray, ink: P.ink },
};

export function relTime(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 10) return 'agora';
  if (s < 60) return `há ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

export function deepLink(s: SessionInfo): string {
  return s.desktopSessionId && /^local_[A-Za-z0-9-]{1,64}$/.test(s.desktopSessionId)
    ? `claude://code/continue?session=${encodeURIComponent(s.desktopSessionId)}`
    : `claude://resume?session=${encodeURIComponent(s.id)}`;
}

export function resumeCommand(s: SessionInfo): string {
  return s.cwd ? `cd "${s.cwd}"; claude --resume ${s.id}` : `claude --resume ${s.id}`;
}

/** Os inventados do ?demo= não existem no servidor: a conversa e a ponte deles vêm de demo.ts. */
const isDemo = (id: string) => DEMO_N > 0 && id.startsWith('demo-');

/** Altura da caixa de resposta: cresce com o texto até este teto, depois rola. */
const TA_MAX = 180;

/** Janela abaixo desta largura (a mesma da container query do CSS): uma coluna só. */
const ESTREITA = 600;

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export class Drawer {
  /** o fundo escurecido (cobre a sala) */
  private el: HTMLElement;
  /** a janela em si, role="dialog" */
  private win: HTMLElement;
  private returnFocus: HTMLElement | null = null;
  /** arrastar, redimensionar e lembrar onde a janela estava */
  private moldura: JanelaMovel;
  /** uma resposta por vez; o destino é lido no momento do envio */
  private sendTo = '';
  private sendFiles: string[] = [];
  /** "Enviar agora": entra no meio da vez em andamento */
  private sendNow = false;
  private sendEscolha: Record<string, unknown> | undefined;
  private sender = new ReplySender(async (text) => {
    await api.enviarResposta(this.sendTo, text, this.sendFiles, this.sendNow, this.sendEscolha);
  });
  /** modelo, esforço e agente da próxima resposta (fixar: para a conversa toda) */
  private escolha: EscolhaSala = { ...ESCOLHA_PADRAO };
  /** agentes que a sessão oferece, para o seletor */
  private agentes: { sessionId: string; list: AgenteSala[]; fonte: string } | null = null;
  private agentesPedidos = '';
  /** ids com "Entregar agora" a caminho do servidor */
  private forcing = new Set<string>();
  /** anexos da resposta em preparo; sobem na hora em que entram */
  private files = new Anexos(
    (file, nome) => api.enviarAnexo(this.session!.id, file, nome),
    (msg) => toast(`${msg}.`, 5000),
  );
  /** comandos e skills da sessão, para o seletor */
  private cmds: { sessionId: string; list: ComandoSala[]; fonte: string } | null = null;
  private pickerOpen = false;
  private session: SessionInfo | null = null;
  private label = '';
  private costume = '';
  private agent: SubagentInfo | null = null;
  private lastLoad = 0;
  private loadTimer: number | null = null;
  private lastActivitySeen = 0;
  private ponte: PonteEstado | null = null;
  private ponteResumo: PonteResumo = {};
  private ponteTimer: number | null = null;
  private draft = '';
  private replySig = '';
  /** escolhas da pergunta com opções, guardadas entre um redesenho e outro */
  private qDraft: Rascunho | null = null;
  private qBusy = false;
  /** HTML de cada bloco já na tela, para só redesenhar (e anunciar) o que mudou no fim */
  private chatHtml: string[] = [];
  private chatPrimeira = true;
  private histSig = '';
  /** histórico de respostas aberto ou fechado (null: o padrão da largura da janela) */
  private histOpen: boolean | null = null;
  onClose: () => void = () => {};
  /** "Mudar apelido" (o nome da lista da ponte); sem ele, o botão não aparece */
  onRenomear: ((s: SessionInfo, nome: string) => Promise<void>) | null = null;
  /** o campo de apelido aberto, ou o pedido a caminho */
  private renomeando: 'nao' | 'editando' | 'enviando' = 'nao';
  /** "Tirar da sala" (depois da confirmação); sem ele, o botão não aparece */
  onTirar: ((s: SessionInfo) => Promise<void>) | null = null;
  /** a confirmação de "Tirar da sala" aberta, ou o pedido a caminho */
  private tirando: 'nao' | 'confirmar' | 'enviando' = 'nao';
  /** as conquistas de hoje de uma sessão (medalhas no crachá), postas por main.ts */
  conquistasDe: ((id: string) => Conquista[]) | null = null;
  /** limites do plano (da conta toda), postos por main.ts */
  plano: Plano | null = null;
  /** "detalhes" do consumo aberto, e o que veio do servidor */
  private consumoAberto = false;
  private consumoDet: { id: string; html: string } | null = null;

  constructor(el: HTMLElement) {
    this.el = el;
    el.classList.add('fundo-modal', 'fundo-cracha');
    this.win = document.createElement('section');
    this.win.className = 'janela-cracha';
    this.win.setAttribute('role', 'dialog');
    this.win.setAttribute('aria-modal', 'true');
    this.win.setAttribute('aria-labelledby', 'cracha-titulo');
    el.appendChild(this.win);
    this.moldura = new JanelaMovel(this.win);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (e.key === 'Tab') this.trapTab(e);
    });
    // clique no fundo (fora da janela) fecha; só se começou no fundo (soltar um arrasto fora não fecha)
    let downOnBackdrop = false;
    el.addEventListener('pointerdown', (e) => {
      downOnBackdrop = e.target === el;
      if (downOnBackdrop) e.preventDefault();
    });
    el.addEventListener('click', (e) => {
      if (e.target === el && downOnBackdrop) this.close();
      downOnBackdrop = false;
    });
    // foco que escapar (clique fora, Alt+Tab) volta para a janela
    document.addEventListener('focusin', (e) => {
      if (!this.el.hidden && e.target instanceof Node && !this.win.contains(e.target)) this.focusFirst();
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  private focusables(): HTMLElement[] {
    return [...this.win.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
  }

  private focusFirst(): void {
    (this.win.querySelector<HTMLElement>('.fechar') ?? this.win).focus({ preventScroll: true });
  }

  private trapTab(e: KeyboardEvent): void {
    const list = this.focusables();
    if (!list.length) {
      e.preventDefault();
      return;
    }
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (active === first || !this.win.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !this.win.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  get openId(): string | null {
    return this.session?.id ?? null;
  }

  /**
   * Abre o crachá. `acao` (pelo menu do botão direito) já abre no campo de apelido ou na confirmação de tirar da
   * sala, quando o crachá deixa (nunca tira sem a confirmação).
   */
  open(s: SessionInfo, label: string, costume: string, agent: SubagentInfo | null = null, acao: 'apelido' | 'tirar' | null = null): void {
    const changed = this.session?.id !== s.id || this.agent?.toolUseId !== agent?.toolUseId;
    this.session = s;
    this.label = label;
    this.costume = costume;
    this.agent = agent;
    if (changed) {
      this.renomeando = 'nao';
      this.tirando = 'nao';
      this.draft = '';
      this.ponte = null;
      this.files.clear();
      this.cmds = null;
      this.pickerOpen = false;
      if (this.consumoAberto && !agent) void this.loadConsumo();
      this.escolha = { ...ESCOLHA_PADRAO };
      this.agentes = null;
      this.agentesPedidos = '';
    }
    if (this.el.hidden) {
      const active = document.activeElement;
      this.returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    }
    const wasHidden = this.el.hidden;
    this.el.hidden = false;
    this.el.classList.add('aberta');
    if (wasHidden) this.moldura.onOpen();
    if (acao === 'apelido' && !agent && this.onRenomear && !isDemo(s.id)) {
      this.renomeando = 'editando';
      this.tirando = 'nao';
    } else if (acao === 'tirar' && !agent && this.onTirar && !isDemo(s.id)) {
      this.tirando = 'confirmar';
      this.renomeando = 'nao';
    }
    this.renderShell();
    this.loadMessages(true);
    this.loadPonte();
    if (this.ponteTimer) clearInterval(this.ponteTimer);
    this.ponteTimer = window.setInterval(() => this.loadPonte(), 3000);
    this.focusFirst();
    // pelo menu: o foco vai direto para o campo de apelido ou para o "Cancelar" da confirmação
    if (acao === 'apelido' && this.renomeando === 'editando') {
      const campo = this.win.querySelector<HTMLInputElement>('#apelido-campo');
      campo?.focus({ preventScroll: true });
      campo?.select();
      campo?.scrollIntoView({ block: 'nearest' });
    } else if (acao === 'tirar' && this.tirando === 'confirmar') {
      const nao = this.win.querySelector<HTMLButtonElement>('.tirar-nao');
      nao?.focus({ preventScroll: true });
      nao?.scrollIntoView({ block: 'nearest' });
    }
  }

  close(): void {
    if (this.el.hidden) return;
    this.moldura.onClose();
    this.el.classList.remove('aberta');
    this.el.hidden = true;
    this.session = null;
    this.agent = null;
    if (this.ponteTimer) clearInterval(this.ponteTimer);
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.onClose();
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }

  /** Chamado a cada atualização das sessões. */
  update(s: SessionInfo | undefined, label: string, costume: string): void {
    if (!this.session || !s || s.id !== this.session.id) return;
    const moved = s.lastActivity !== this.lastActivitySeen;
    this.session = s;
    this.label = label;
    this.costume = costume;
    this.renderHeader();
    this.renderReply();
    if (moved) this.loadMessages(false);
    if (moved && this.consumoAberto && !this.agent) void this.loadConsumo();
  }

  setPonteResumo(p: PonteResumo): void {
    this.ponteResumo = p;
    if (this.session) this.renderReply();
  }

  ponteMudou(sessionId: string): void {
    if (sessionId === this.session?.id) this.loadPonte();
  }

  private loadMessages(force: boolean): void {
    if (!this.session) return;
    const wait = force ? 0 : Math.max(0, 1200 - (Date.now() - this.lastLoad));
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = window.setTimeout(async () => {
      const s = this.session;
      if (!s) return;
      this.lastLoad = Date.now();
      this.lastActivitySeen = s.lastActivity;
      const box = this.el.querySelector<HTMLElement>('.conversa');
      try {
        const msgs = isDemo(s.id) ? demoConversa(s.id, Date.now()) : await api.messages(s.id, this.agent?.agentId);
        if (this.session?.id === s.id) this.renderMessages(msgs);
      } catch (err) {
        if (box) {
          this.chatHtml = [];
          box.innerHTML = `<p class="vazio vazio-conversa">Não deu para ler a conversa: ${esc((err as Error).message)}.</p>`;
        }
      }
    }, wait);
  }

  private async loadPonte(): Promise<void> {
    const s = this.session;
    if (!s || this.agent || (!HAS_TOKEN && !isDemo(s.id))) return;
    try {
      const estado = isDemo(s.id) ? demoPonte(s.id, Date.now()) : await api.ponteEstado(s.id);
      if (this.session?.id === s.id) {
        this.ponte = estado;
        this.renderReply();
      }
    } catch {
      /* servidor fora; o SSE avisa */
    }
  }

  private renderShell(): void {
    this.win.innerHTML = `
      <div class="gaveta-topo">
        <span class="prendedor">${this.agent ? 'Dossiê do agente' : 'Crachá'}</span>
        <button class="fechar" type="button">Fechar ✕</button>
      </div>
      <div class="cracha-corpo">
        <header class="cracha"></header>
        <section class="contexto" aria-label="Contexto de código"></section>
        <div class="conversa-area">
          <section class="conversa" role="log" aria-label="Conversa" aria-live="off" aria-relevant="additions" tabindex="0"><p class="vazio vazio-conversa">Lendo a conversa…</p></section>
          <button type="button" class="pilula-nova" hidden>↓ nova mensagem</button>
        </div>
        <section class="resposta" aria-label="Responder"></section>
        <section class="historico" aria-labelledby="hist-titulo" hidden>
          <button type="button" class="hist-alternar" aria-expanded="true" aria-controls="hist-corpo"><span id="hist-titulo">Respostas enviadas</span><span class="contagem"></span><span class="seta" aria-hidden="true"></span></button>
          <div class="hist-corpo" id="hist-corpo"></div>
        </section>
      </div>`;
    // tab: crachá → conversa → resposta → histórico (a ordem do HTML; o grid só posiciona)
    this.replySig = '';
    this.histSig = '';
    this.chatHtml = [];
    this.chatPrimeira = true;
    this.win.querySelector('.fechar')!.addEventListener('click', () => this.close());
    const box = this.win.querySelector<HTMLElement>('.conversa')!;
    const pill = this.win.querySelector<HTMLButtonElement>('.pilula-nova')!;
    box.addEventListener('scroll', () => {
      if (!pill.hidden && pertoDoFim(box.scrollHeight, box.scrollTop, box.clientHeight)) pill.hidden = true;
    }, { passive: true });
    pill.addEventListener('click', () => {
      box.scrollTo({ top: box.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      pill.hidden = true;
      box.focus({ preventScroll: true });
    });
    const hist = this.win.querySelector<HTMLElement>('.historico')!;
    hist.querySelector('.hist-alternar')!.addEventListener('click', () => {
      this.histOpen = !this.histAberto(hist);
      this.mostrarHistorico(hist, this.histOpen);
    });
    this.moldura.decorate();
    this.renderHeader();
    this.renderReply();
  }

  private renderHeader(): void {
    const s = this.session;
    if (!s) return;
    const head = this.el.querySelector<HTMLElement>('.cracha')!;
    const ctx = this.el.querySelector<HTMLElement>('.contexto')!;
    const stamp = STAMP[s.state];
    head.innerHTML = '';

    const foto = document.createElement('div');
    foto.className = 'foto';
    foto.appendChild(this.agent ? portrait('agente', 3, 'PARADO') : portrait(this.costume, 3, s.state));
    head.appendChild(foto);

    const info = document.createElement('div');
    info.className = 'cracha-info';
    const carimbo = document.createElement('div');
    carimbo.className = 'carimbo';
    carimbo.style.background = stamp.color;
    carimbo.appendChild(pixelText(this.agent ? 'AGENTE SECRETO' : stamp.text, stamp.ink, 2));
    info.appendChild(carimbo);
    const h = document.createElement('h2');
    h.id = 'cracha-titulo';
    h.textContent = this.agent ? this.agent.description : this.label;
    info.appendChild(h);
    const motivo = document.createElement('p');
    motivo.className = 'motivo';
    motivo.textContent = this.agent
      ? `subagente ${this.agent.agentType ?? ''} de “${this.label}”`.replace('  ', ' ')
      : `${s.stateReason} · ${relTime(s.lastActivity)}`;
    info.appendChild(motivo);
    const medalhas = this.agent ? [] : this.conquistasDe?.(s.id) ?? [];
    if (medalhas.length) {
      const ul = document.createElement('ul');
      ul.className = 'medalhas';
      ul.setAttribute('aria-label', 'Conquistas de hoje');
      for (const c of medalhas) {
        const li = document.createElement('li');
        const txt = `${c.nome}: ${c.descricao}`;
        li.title = txt;
        const img = medalha(c.id);
        const cv = document.createElement('canvas');
        cv.width = img.width * 2;
        cv.height = img.height * 2;
        const cx = cv.getContext('2d')!;
        cx.imageSmoothingEnabled = false;
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        cv.setAttribute('role', 'img');
        cv.setAttribute('aria-label', txt);
        li.appendChild(cv);
        ul.appendChild(li);
      }
      info.appendChild(ul);
    }
    head.appendChild(info);

    // contexto de código
    const rows: string[] = [];
    if (s.cwd) rows.push(`<dt>Projeto</dt><dd class="mono" title="${esc(s.cwd)}">${esc(s.cwd)}</dd>`);
    if (s.gitBranch) rows.push(`<dt>Branch</dt><dd class="mono">${esc(s.gitBranch)}</dd>`);
    if (s.activity && !this.agent) {
      rows.push(
        `<dt>Agora</dt><dd><span class="atividade a-${s.activity.kind}">${esc(s.activity.label)}</span>${
          s.activity.detail ? `<code class="detalhe" title="${esc(s.activity.detail)}">${esc(s.activity.detail)}</code>` : ''
        }</dd>`,
      );
    }
    rows.push(`<dt>Última atividade</dt><dd>${esc(relTime(s.lastActivity))}</dd>`);
    if (s.navegador && !this.agent) {
      rows.push(`<dt>Navegador</dt><dd>${s.navegador.tipo === 'chrome' ? 'usou o Chrome' : 'usou o navegador do app'} ${esc(relTime(s.navegador.em))}</dd>`);
    }
    rows.push(...this.consumoRows(s));
    let html = `<dl>${rows.join('')}</dl>`;
    if (this.consumoAberto && !this.agent) {
      html += `<div class="consumo-det" id="consumo-det">${this.consumoDet?.id === s.id ? this.consumoDet.html : '<p class="vazio">Lendo…</p>'}</div>`;
    }
    if (s.filesTouched.length && !this.agent) {
      html += `<h3>Arquivos mexidos</h3><ul class="arquivos">${s.filesTouched
        .slice(0, 8)
        .map((f) => `<li title="${esc(f)}"><code>${esc(baseName(f))}</code></li>`)
        .join('')}</ul>`;
    }
    if (s.subagents.length) {
      html += `<h3>Agentes secretos em campo</h3><ul class="agentes">${s.subagents
        .map(
          (a, i) =>
            `<li><button type="button" data-i="${i}" ${a.agentId ? '' : 'disabled'} class="${this.agent?.toolUseId === a.toolUseId ? 'atual' : ''}">${esc(a.description)}${
              a.background ? ' <small>em segundo plano</small>' : ''
            }</button></li>`,
        )
        .join('')}</ul>`;
    }
    const podeTirar = !this.agent && !!this.onTirar && !isDemo(s.id);
    const podeRenomear = !this.agent && !!this.onRenomear && !isDemo(s.id);
    html += `<div class="acoes">
      ${this.agent ? '<button type="button" class="voltar">← Voltar para a sessão</button>' : ''}
      <button type="button" class="abrir primario">Abrir no Claude</button>
      <button type="button" class="copiar">Copiar comando</button>
      ${podeRenomear && this.renomeando === 'nao' ? '<button type="button" class="renomear">Mudar apelido</button>' : ''}
      ${podeTirar && this.tirando === 'nao' ? '<button type="button" class="tirar">Tirar da sala</button>' : ''}
    </div>`;
    if (podeRenomear && this.renomeando !== 'nao') {
      const ocupado = this.renomeando === 'enviando' ? ' disabled' : '';
      html += `<form class="form-apelido" novalidate>
        <label for="apelido-campo">Apelido na sala <small>(vazio volta o título)</small></label>
        <div class="linha-apelido">
          <input id="apelido-campo" type="text" maxlength="${MAX_NOME}" autocomplete="off" value="${esc(s.ponteNome ?? '')}" placeholder="${esc(s.title)}"${ocupado}>
          <button type="submit" class="primario apelido-ok"${ocupado}>${this.renomeando === 'enviando' ? 'Salvando…' : 'Salvar'}</button>
          <button type="button" class="apelido-nao"${ocupado}>Cancelar</button>
        </div>
      </form>`;
    }
    if (podeTirar && this.tirando !== 'nao') {
      const ocupado = this.tirando === 'enviando' ? ' disabled' : '';
      html += `<div class="confirmar-tirar" role="group" aria-labelledby="tirar-pergunta">
        <p id="tirar-pergunta">${esc(perguntaTirar(this.label))}</p>
        <div class="acoes"><button type="button" class="tirar-sim"${ocupado}>${this.tirando === 'enviando' ? 'Tirando…' : 'Tirar'}</button><button type="button" class="tirar-nao"${ocupado}>Cancelar</button></div>
      </div>`;
    }
    const focoNoConsumo = document.activeElement?.classList.contains('consumo-alternar') ?? false;
    // o redesenho troca os botões: o foco volta para o mesmo botão da confirmação
    const focoTirar = ['tirar', 'tirar-sim', 'tirar-nao'].find((c) => document.activeElement?.classList.contains(c));
    ctx.innerHTML = html;
    if (focoTirar) ctx.querySelector<HTMLButtonElement>(`.${focoTirar}`)?.focus({ preventScroll: true });
    const alternar = ctx.querySelector<HTMLButtonElement>('.consumo-alternar');
    if (alternar) {
      if (focoNoConsumo) alternar.focus({ preventScroll: true });
      alternar.addEventListener('click', () => {
        this.consumoAberto = !this.consumoAberto;
        this.renderHeader();
        if (this.consumoAberto) this.loadConsumo();
      });
    }
    ctx.querySelectorAll<HTMLButtonElement>('.agentes button').forEach((b) =>
      b.addEventListener('click', () => {
        const a = s.subagents[Number(b.dataset.i)];
        if (a) this.open(s, this.label, this.costume, a);
      }),
    );
    ctx.querySelector('.voltar')?.addEventListener('click', () => this.open(s, this.label, this.costume, null));
    ctx.querySelector('.abrir')!.addEventListener('click', () => this.openInClaude());
    ctx.querySelector('.renomear')?.addEventListener('click', () => {
      this.renomeando = 'editando';
      this.renderHeader();
      const campo = ctx.querySelector<HTMLInputElement>('#apelido-campo');
      campo?.focus({ preventScroll: true });
      campo?.select();
    });
    const formApelido = ctx.querySelector<HTMLFormElement>('.form-apelido');
    if (formApelido) {
      const campo = formApelido.querySelector<HTMLInputElement>('#apelido-campo')!;
      const cancelar = () => {
        this.renomeando = 'nao';
        this.renderHeader();
        ctx.querySelector<HTMLButtonElement>('.renomear')?.focus({ preventScroll: true });
      };
      formApelido.querySelector('.apelido-nao')!.addEventListener('click', cancelar);
      campo.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelar();
        }
      });
      formApelido.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.renomear(s, campo.value);
      });
    }
    ctx.querySelector('.tirar')?.addEventListener('click', () => {
      this.tirando = 'confirmar';
      this.renderHeader();
      ctx.querySelector<HTMLButtonElement>('.tirar-nao')?.focus({ preventScroll: true });
    });
    ctx.querySelector('.tirar-nao')?.addEventListener('click', () => {
      this.tirando = 'nao';
      this.renderHeader();
      ctx.querySelector<HTMLButtonElement>('.tirar')?.focus({ preventScroll: true });
    });
    ctx.querySelector('.tirar-sim')?.addEventListener('click', () => void this.tirar(s));
    ctx.querySelector('.copiar')!.addEventListener('click', async () => {
      await this.copy(resumeCommand(s));
      toast('Comando copiado. Cole no terminal para retomar a sessão.');
    });
  }

  private async renomear(s: SessionInfo, nome: string): Promise<void> {
    if (!this.onRenomear || this.renomeando === 'enviando') return;
    this.renomeando = 'enviando';
    this.renderHeader();
    try {
      await this.onRenomear(s, nome.trim());
      this.renomeando = 'nao';
    } catch (err) {
      this.renomeando = 'editando';
      toast(`Não mudei o apelido: ${(err as Error).message}.`, 6000);
    }
    if (this.session?.id === s.id) this.renderHeader();
  }

  private async tirar(s: SessionInfo): Promise<void> {
    if (!this.onTirar || this.tirando === 'enviando') return;
    this.tirando = 'enviando';
    this.renderHeader();
    try {
      await this.onTirar(s);
      this.tirando = 'nao';
      if (this.session?.id === s.id) this.close();
    } catch (err) {
      this.tirando = 'confirmar';
      if (this.session?.id === s.id) this.renderHeader();
      toast(`Não tirei da sala: ${(err as Error).message}.`, 6000);
    }
  }

  /** Contexto (barra) e a linha do plano, no cartão de contexto; no dossiê do agente, o contexto dele. */
  private consumoRows(s: SessionInfo): string[] {
    const out: string[] = [];
    if (this.agent) {
      const a = s.medida?.agentes?.find((x) => x.agentId === this.agent!.agentId);
      if (a) {
        const txt = a.pct !== undefined && a.total ? `${kTokens(a.used)} / ${kTokens(a.total)} · ${pct(a.pct)}` : `~${numeroPtBR(a.used)} tokens`;
        out.push(`<dt>Contexto</dt><dd class="consumo-dd">${a.pct !== undefined ? barraHtml(a.pct, 'Contexto do agente') : ''}<span>${esc(txt)}</span></dd>`);
      }
      return out;
    }
    const c = contextoDe(s);
    const ctxTxt = !c
      ? 'sem medida'
      : c.total && c.pct !== undefined
        ? `${kTokens(c.usado)} / ${kTokens(c.total)} · ${pct(c.pct)}`
        : `~${kTokens(c.usado)} (estimativa)`;
    out.push(
      `<dt>Contexto</dt><dd class="consumo-dd" title="${esc(c ? textoContexto(c) : '')}">${c?.pct !== undefined ? barraHtml(c.pct, 'Contexto') : ''}<span>${esc(ctxTxt)}</span>${
        s.medida?.model ? `<small class="mono">${esc(s.medida.model)}</small>` : ''
      }</dd>`,
    );
    out.push(`<dt>Plano</dt><dd class="consumo-dd"><span>${esc(textoPlano(this.plano).replace(/^Plano: /, ''))}</span></dd>`);
    const hoje = s.consumo?.hoje;
    out.push(
      `<dt>Tokens</dt><dd class="consumo-dd"><span>${hoje ? `hoje ${compacto(hoje)}` : '—'}</span><button type="button" class="consumo-alternar ligacao" aria-expanded="${this.consumoAberto}" aria-controls="consumo-det">${
        this.consumoAberto ? 'esconder' : 'detalhes'
      }</button></dd>`,
    );
    return out;
  }

  private async loadConsumo(): Promise<void> {
    const s = this.session;
    if (!s) return;
    let html: string;
    if (isDemo(s.id)) html = '<p class="vazio">A demonstração não tem tokens lidos de transcript.</p>';
    else {
      try {
        const r = await api.consumo(s.id);
        const d = r.sessoes[0];
        const tot = (u: { entrada: number; saida: number; cacheEscrita: number; cacheLeitura: number }) => u.entrada + u.saida + u.cacheEscrita + u.cacheLeitura;
        const linha = (rot: string, u: Parameters<typeof tot>[0]) =>
          `<tr><th scope="row">${esc(rot)}</th><td>${compacto(u.entrada)}</td><td>${compacto(u.saida)}</td><td>${compacto(u.cacheEscrita + u.cacheLeitura)}</td><td>${compacto(tot(u))}</td></tr>`;
        html = d
          ? `<table class="tokens"><thead><tr><th scope="col"></th><th scope="col">entrada</th><th scope="col">saída</th><th scope="col">cache</th><th scope="col">total</th></tr></thead><tbody>${linha(
              'hoje',
              d.hoje,
            )}${d.ultimaVez ? linha('última vez', d.ultimaVez) : ''}${d.subagentes
              .filter((x) => tot(x.hoje) > 0)
              .map((x) => linha(`↳ ${x.descricao ?? x.tipo ?? x.agentId}`, x.hoje))
              .join('')}</tbody></table>${
              d.porModelo.length ? `<p class="por-modelo">Por modelo hoje: ${d.porModelo.map((m) => `${esc(m.modelo)} ${compacto(tot(m.hoje))}`).join(' · ')}</p>` : ''
            }${d.custoHoje !== undefined ? `<p class="custo">≈ ${dolares(d.custoHoje)} hoje (estimativa pelos preços da API; não é fatura)</p>` : ''}${
              d.parcial ? '<p class="nota">O trecho lido do transcript não cobre o dia todo: o número de hoje pode estar abaixo do real.</p>' : ''
            }`
          : '<p class="vazio">Nada lido.</p>';
      } catch (err) {
        html = `<p class="vazio">Não deu para ler os tokens: ${esc((err as Error).message)}.</p>`;
      }
    }
    if (this.session?.id !== s.id) return;
    this.consumoDet = { id: s.id, html };
    if (this.consumoAberto) this.renderHeader();
  }

  private async copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  private async openInClaude(): Promise<void> {
    const s = this.session;
    if (!s) return;
    const copied = await this.copy(resumeCommand(s));
    window.location.href = deepLink(s);
    toast(
      copied
        ? 'Abrindo no app do Claude. Se nada abrir, o comando claude --resume já está copiado.'
        : 'Abrindo no app do Claude. Se nada abrir, use o botão Copiar comando.',
      6000,
    );
  }

  private renderMessages(msgs: ChatMessage[]): void {
    const box = this.el.querySelector<HTMLElement>('.conversa');
    const pill = this.el.querySelector<HTMLElement>('.pilula-nova');
    if (!box || !pill) return;
    if (!msgs.length) {
      this.chatHtml = [];
      box.innerHTML = '<p class="vazio vazio-conversa">Nada de conversa no trecho lido.</p>';
      return;
    }
    const perto = pertoDoFim(box.scrollHeight, box.scrollTop, box.clientHeight);
    const html = agruparConversa(msgs).map(blocoHtml);
    // só o que mudou no fim sai e entra de novo: o resto fica (com o que estiver aberto) e o leitor
    // de tela anuncia só o que chegou
    const keep = this.chatHtml.length ? prefixoIgual(this.chatHtml, html) : 0;
    if (!this.chatHtml.length) box.innerHTML = '';
    const old = [...box.children] as HTMLElement[];
    const wasOpen = old.slice(keep).map((el) => el instanceof HTMLDetailsElement && el.open);
    old.slice(keep).forEach((el) => el.remove());
    const tpl = document.createElement('template');
    tpl.innerHTML = html.slice(keep).join('');
    // um grupo de ferramentas que só ganhou mais uma continua aberto se estava
    if (wasOpen[0] && tpl.content.firstElementChild instanceof HTMLDetailsElement) tpl.content.firstElementChild.open = true;
    box.append(tpl.content);
    const novidade = keep < html.length;
    this.chatHtml = html;
    const acao = decidirRolagem({ primeira: this.chatPrimeira, novidade, pertoDoFim: perto });
    if (acao === 'fim') {
      box.scrollTop = box.scrollHeight;
      pill.hidden = true;
    } else if (acao === 'pilula') {
      pill.hidden = false;
    }
    if (this.chatPrimeira) {
      this.chatPrimeira = false;
      // a conversa inteira chega de uma vez ao abrir: só depois disso o leitor de tela acompanha
      requestAnimationFrame(() => box.setAttribute('aria-live', 'polite'));
    }
  }

  private renderReply(): void {
    const s = this.session;
    const box = this.el.querySelector<HTMLElement>('.resposta');
    if (!s || !box) return;
    if (this.agent) {
      this.replySig = '';
      box.innerHTML = '<p class="dica">Subagentes respondem ao Claude da sessão, não a você.</p>';
      this.renderHistorico(false);
      return;
    }
    const conectada = this.ponte?.conectada ?? this.ponteResumo[s.id]?.conectada ?? false;
    const questions = s.openQuestions ?? [];
    const pq = this.ponte?.pergunta;
    const pqOpen = pq?.status === 'aberta' && HAS_TOKEN ? pq : undefined;
    if (pqOpen && this.qDraft?.toolUseId !== pqOpen.toolUseId) this.qDraft = novoRascunho(pqOpen);
    const ocupada = sessaoOcupada(this.ponte?.ocupada, s.state);
    this.renderHistorico(ocupada);
    // o histórico se redesenha sozinho: mudar a situação de uma resposta não mexe na caixa em que se escreve
    const sig = JSON.stringify([
      s.id, s.state, conectada, ocupada, questions, HAS_TOKEN || isDemo(s.id), pq?.toolUseId, pq?.status, this.qBusy,
      s.modelo, this.ponte?.modelo, this.agentes?.sessionId === s.id ? this.agentes.list.length : -1,
    ]);
    if (sig === this.replySig && box.childElementCount) return;
    this.replySig = sig;
    const textarea = box.querySelector<HTMLTextAreaElement>('textarea');
    if (textarea) this.draft = textarea.value;
    const focused = document.activeElement === textarea;
    // foco dentro do formulário da pergunta: volta para o mesmo campo depois do redesenho
    const act = document.activeElement as HTMLElement | null;
    const qFocus =
      act && box.contains(act) && act.dataset.q !== undefined
        ? `[data-q="${act.dataset.q}"]${act.dataset.op !== undefined ? `[data-op="${act.dataset.op}"]` : '[data-outro]'}`
        : null;

    // toda sessão na sala tem ponte; "quieta" = o mod não consultou nos últimos segundos (a resposta espera na fila)
    const ponteHtml = `<span class="ponte ${conectada ? 'ok' : 'nao'}"><span class="luz" aria-hidden="true"></span>${
      conectada ? 'Ponte conectada' : 'Ponte quieta: a resposta espera na fila'
    }</span>`;
    let html = '';
    let comTopo = false;

    const fim = pq && !pqOpen ? situacao(pq) : null;
    if (fim) html += `<p class="situacao-pergunta ${pq!.status}" role="status">${esc(fim)}</p>`;
    if (pqOpen && this.qDraft) {
      html += formHtml(pqOpen, this.qDraft, this.qBusy);
    } else if (questions.length && pq?.status !== 'respondida') {
      html += `<div class="pergunta-aberta"><p><strong>O Claude fez uma pergunta com opções.</strong> Responda no app: a sessão está parada no diálogo. Para responder daqui, a sessão precisa do mod novo (rode /reload-plugins nela).</p>${questions
        .map(
          (q) =>
            `<p class="q">${esc(q.question)}</p>${q.options.length ? `<ul>${q.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}`,
        )
        .join('')}<button type="button" class="abrir2 primario">Abrir no Claude</button></div>`;
    } else if (!HAS_TOKEN && !isDemo(s.id)) {
      html += '<p class="dica">Esta página não recebeu o token da ponte. Abra a sala pelo endereço do servidor (http://127.0.0.1:4777).</p>';
    } else {
      comTopo = true;
      html += `<div class="composer-topo"><label for="resposta-texto" class="rotulo">Responder ao Claude</label>${ponteHtml}</div>
        <textarea id="resposta-texto" rows="2" maxlength="8000" placeholder="${
          ocupada ? 'Ela está trabalhando. Enviar espera a vez; Enviar agora entra no meio do trabalho.' : 'Escreva a resposta'
        }" aria-describedby="resposta-teclas"></textarea>
        <ul class="anexos-lista" aria-label="Anexos" hidden></ul>
        <div class="seletor-comandos" id="seletor-comandos" ${this.pickerOpen ? '' : 'hidden'}>
          <input type="search" class="filtro-cmd" placeholder="Filtrar comandos e skills" aria-label="Filtrar comandos e skills" />
          <ul class="lista-cmd"><li class="vazio">Carregando…</li></ul>
          <p class="dica fonte-cmd"></p>
        </div>
        ${this.escolhaHtml(s)}
        <div class="linha-envio">
          <button type="button" class="anexar" title="Imagens e arquivos; também dá para colar ou arrastar na caixa">Anexar</button>
          <input type="file" class="arquivo" accept="${ACCEPT}" multiple hidden />
          <button type="button" class="abrir-comandos" aria-expanded="${this.pickerOpen}" aria-controls="seletor-comandos">/ Comandos e skills</button>
          <span class="botoes-envio">${
            ocupada
              ? `<button type="button" class="enviar-agora" ${this.sender.busy ? 'disabled' : ''} title="Entrega no meio da vez em andamento">Enviar agora</button>`
              : ''
          }<button type="button" class="enviar primario" ${this.sender.busy ? 'disabled' : ''} title="${
            ocupada ? 'Entra quando ela terminar a vez' : 'Entra como uma mensagem sua, quando a sessão estiver livre'
          }">Enviar</button></span>
        </div>
        <p class="teclas" id="resposta-teclas">${
          ocupada
            ? 'Enviar: entra quando ela terminar a vez. Enviar agora: o Claude lê no próximo passo, sem parar o que está fazendo.'
            : 'Enter envia · Shift+Enter quebra linha · cole ou arraste arquivos'
        }</p>`;
    }
    if (!comTopo) html = `<div class="composer-topo">${ponteHtml}</div>` + html;
    box.innerHTML = html;
    box.querySelector('.abrir2')?.addEventListener('click', () => this.openInClaude());
    if (pqOpen) this.wireQuestion(box, s.id, qFocus);
    const ta = box.querySelector<HTMLTextAreaElement>('textarea');
    const send = box.querySelector<HTMLButtonElement>('.enviar');
    if (ta) {
      ta.value = this.draft;
      if (focused) ta.focus();
      ta.addEventListener('input', () => (this.draft = ta.value));
      ta.addEventListener('keydown', (e) => {
        // Shift+Enter segue o padrão do textarea (quebra linha); Enter da IME fica com a IME
        if (replyKeyAction(e) !== 'enviar') return;
        e.preventDefault();
        void this.submitReply(s.id, false);
      });
    }
    send?.addEventListener('click', () => void this.submitReply(s.id, true));
    box.querySelector('.enviar-agora')?.addEventListener('click', () => void this.submitReply(s.id, true, true));
    this.wireEscolha(box, s.id);
    if (ta) {
      this.wireExtras(box, ta, s.id);
      this.autoGrow(ta);
      ta.addEventListener('input', () => this.autoGrow(ta));
    }
  }

  /** Modelo, esforço, fixar e agente: uma linha compacta acima dos botões de envio. */
  private escolhaHtml(s: SessionInfo): string {
    const e = this.escolha;
    const ag = this.agentes?.sessionId === s.id ? this.agentes : null;
    const opts = <T extends string>(list: ReadonlyArray<{ value: T; label: string }>, cur: T) =>
      list.map((o) => `<option value="${esc(o.value)}" ${o.value === cur ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const agentes = ag?.list ?? [];
    const escolhido = agentes.find((a) => a.name === e.agente);
    const info = linhaModelo(s.modelo, this.ponte?.modelo);
    return `<div class="ficha-escolha">
        <div class="ficha-topo"><span class="ficha-titulo" id="ficha-escolha-titulo">Como responder</span>${
          info ? `<span class="modelo-agora">${esc(info)}</span>` : ''
        }</div>
        <div class="linha-escolha" role="group" aria-labelledby="ficha-escolha-titulo">
          <label class="campo"><span>Modelo</span><select class="sel-modelo">${opts(MODELOS, e.modelo)}</select></label>
          <label class="campo"><span>Esforço</span><select class="sel-esforco">${opts(ESFORCOS, e.esforco)}</select></label>
          <label class="campo campo-agente"><span>Agente</span><select class="sel-agente"><option value="">o Claude da conversa</option>${agentes
            .map((a) => `<option value="${esc(a.name)}" ${a.name === e.agente ? 'selected' : ''} title="${esc(a.description)}">${esc(a.name)}</option>`)
            .join('')}${e.agente && !escolhido ? `<option value="${esc(e.agente)}" selected>${esc(e.agente)}</option>` : ''}</select></label>
        </div>
        <div class="ficha-rodape">
          <label class="fixar" title="Vale para esta conversa até você soltar (padrão + fixar). Sem marcar, vale só para a vez desta resposta."><input type="checkbox" class="chk-fixar" ${e.fixar ? 'checked' : ''} /><span>Fixar para esta conversa</span></label>
          <span class="dica-fixar">${e.fixar ? 'vale até você soltar' : 'sem fixar, vale só para esta resposta'}</span>
        </div>${
          escolhido?.description
            ? `<p class="desc-agente" title="${esc(escolhido.description)}"><strong>${esc(escolhido.name)}</strong> ${esc(escolhido.description)}</p>`
            : ''
        }${ag?.fonte === 'disco' && agentes.length ? '<p class="desc-agente">Agentes do disco; a lista da conversa chega quando o mod mandar.</p>' : ''}
      </div>`;
  }

  private wireEscolha(box: HTMLElement, sessionId: string): void {
    const modelo = box.querySelector<HTMLSelectElement>('.sel-modelo');
    if (!modelo) return;
    const esforco = box.querySelector<HTMLSelectElement>('.sel-esforco')!;
    const fixar = box.querySelector<HTMLInputElement>('.chk-fixar')!;
    const agente = box.querySelector<HTMLSelectElement>('.sel-agente')!;
    const read = () => {
      this.escolha = {
        modelo: modelo.value as EscolhaSala['modelo'],
        esforco: esforco.value as EscolhaSala['esforco'],
        fixar: fixar.checked,
        agente: agente.value,
      };
    };
    modelo.addEventListener('change', read);
    esforco.addEventListener('change', read);
    fixar.addEventListener('change', () => {
      read();
      const dica = box.querySelector('.dica-fixar');
      if (dica) dica.textContent = fixar.checked ? 'vale até você soltar' : 'sem fixar, vale só para esta resposta';
    });
    agente.addEventListener('change', () => {
      read();
      // a descrição do agente escolhido aparece embaixo
      this.replySig = '';
      this.renderReply();
      this.el.querySelector<HTMLSelectElement>('.resposta .sel-agente')?.focus();
    });
    if (this.agentesPedidos !== sessionId && !isDemo(sessionId)) {
      this.agentesPedidos = sessionId;
      api
        .agentes(sessionId)
        .then((r) => {
          if (this.session?.id !== sessionId) return;
          this.agentes = { sessionId, list: r.agentes, fonte: r.fonte };
          this.renderReply();
        })
        .catch(() => (this.agentesPedidos = ''));
    }
  }

  /** Abre (imagem) ou baixa (o resto) um anexo já enviado, pela rota com token. */
  private async abrirAnexo(sessionId: string, id: string, nome: string): Promise<void> {
    try {
      const blob = await api.anexoArquivo(sessionId, id);
      const url = URL.createObjectURL(blob);
      if (abreNaPagina(nome)) window.open(url, '_blank', 'noopener');
      else {
        const a = document.createElement('a');
        a.href = url;
        a.download = nome;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast(`Não deu para abrir: ${(err as Error).message}.`, 6000);
    }
  }

  /** A caixa cresce com o texto, de 2 linhas até TA_MAX; passou disso, rola. */
  private autoGrow(ta: HTMLTextAreaElement): void {
    ta.style.height = 'auto';
    const h = Math.min(TA_MAX, ta.scrollHeight + 4);
    ta.style.height = `${h}px`;
    ta.style.overflowY = ta.scrollHeight + 4 > TA_MAX ? 'auto' : 'hidden';
  }

  private histAberto(hist: HTMLElement): boolean {
    return hist.querySelector('.hist-alternar')?.getAttribute('aria-expanded') === 'true';
  }

  private mostrarHistorico(hist: HTMLElement, aberto: boolean): void {
    hist.querySelector('.hist-alternar')?.setAttribute('aria-expanded', String(aberto));
    hist.classList.toggle('fechado', !aberto);
    hist.querySelector<HTMLElement>('.hist-corpo')!.hidden = !aberto;
  }

  /**
   * Respostas enviadas daqui, a mais nova primeiro, com a situação de cada uma e "Entregar agora".
   * Mora na coluna da esquerda (ou depois da caixa de resposta, na janela estreita), com rolagem própria.
   */
  private renderHistorico(ocupada: boolean): void {
    const s = this.session;
    const det = this.el.querySelector<HTMLElement>('.historico');
    if (!s || !det) return;
    const semPonte = !!this.agent || (!HAS_TOKEN && !isDemo(s.id));
    const respostas = this.ponte?.respostas ?? [];
    const minuto = Math.floor(Date.now() / 60_000);
    const sig = JSON.stringify([s.id, semPonte, ocupada, respostas, [...this.forcing], minuto]);
    if (sig === this.histSig) return;
    this.histSig = sig;
    det.hidden = semPonte;
    if (semPonte) return;
    const estreita = this.win.clientWidth > 0 && this.win.clientWidth < ESTREITA;
    this.mostrarHistorico(det, this.histOpen ?? !estreita);
    det.querySelector('.contagem')!.textContent = respostas.length ? String(respostas.length) : '';
    const corpo = det.querySelector<HTMLElement>('.hist-corpo')!;
    // foco num "Entregar agora": volta para o mesmo depois do redesenho
    const act = document.activeElement as HTMLElement | null;
    const refocus = act && corpo.contains(act) ? act.dataset.id : undefined;
    if (!respostas.length) {
      corpo.innerHTML =
        '<p class="vazio vazio-hist">Nenhuma resposta enviada daqui ainda. O que você mandar aparece aqui, com a situação de cada uma.</p>';
      return;
    }
    corpo.innerHTML = `<ol class="minhas">${respostas
      .slice(-30)
      .reverse()
      .map((r) => {
        const st = situacaoResposta(r);
        const quando = relTime(r.status === 'entregue' ? (r.deliveredAt ?? r.createdAt) : r.createdAt);
        const forcando = this.forcing.has(r.id);
        return `<li class="${st.classe}"><div class="linha-st"><span class="st">${esc(st.rotulo)}</span><span class="quando">${esc(quando)}</span></div><p class="txt" title="${esc(
          r.text,
        )}">${esc(r.text.length > 240 ? r.text.slice(0, 239) + '…' : r.text)}</p>${
          chipsDaEscolha(r.escolha).length
            ? `<span class="chips-escolha">${chipsDaEscolha(r.escolha).map((c) => `<span class="chip-escolha">${esc(c)}</span>`).join('')}</span>`
            : ''
        }${r.anexos?.length ? anexosHtml(r.anexos) : ''}${
          st.podeForcar
            ? `<button type="button" class="entregar-agora" data-id="${esc(r.id)}" ${forcando ? 'disabled' : ''} title="${
                ocupada ? 'O Claude lê no próximo passo da vez em andamento, sem parar o que está fazendo' : 'Entrega já, como uma mensagem sua'
              }">Entregar agora</button>`
            : ''
        }</li>`;
      })
      .join('')}</ol>`;
    corpo.querySelectorAll<HTMLButtonElement>('.entregar-agora').forEach((b) =>
      b.addEventListener('click', () => void this.forceDelivery(s.id, b.dataset.id ?? '')),
    );
    corpo.querySelectorAll<HTMLButtonElement>('.abrir-anexo').forEach((b) =>
      b.addEventListener('click', () => void this.abrirAnexo(s.id, b.dataset.anexo ?? '', b.dataset.nome ?? 'anexo')),
    );
    if (refocus) corpo.querySelector<HTMLElement>(`[data-id="${CSS.escape(refocus)}"]`)?.focus();
  }

  /** Arrastar e soltar arquivos na área de resposta. */
  private wireDrop(box: HTMLElement): void {
    box.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      box.classList.add('soltando');
    });
    box.addEventListener('dragleave', (e) => {
      if (e.target === box) box.classList.remove('soltando');
    });
    box.addEventListener('drop', (e) => {
      box.classList.remove('soltando');
      if (!e.dataTransfer?.files.length || !box.querySelector('textarea')) return;
      e.preventDefault();
      this.files.add([...e.dataTransfer.files]);
    });
  }

  /** Anexos (botão, arrastar, colar) e o seletor de comandos e skills. */
  private wireExtras(box: HTMLElement, ta: HTMLTextAreaElement, sessionId: string): void {
    const input = box.querySelector<HTMLInputElement>('.arquivo')!;
    this.files.onChange = () => {
      box.querySelectorAll<HTMLButtonElement>('.enviar, .enviar-agora').forEach((b) => (b.disabled = this.sender.busy || this.files.subindo));
    };
    this.files.mount(box.querySelector<HTMLElement>('.anexos-lista'));
    box.querySelector('.anexar')!.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      if (input.files?.length) this.files.add([...input.files]);
      input.value = '';
    });
    ta.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      this.files.add(files);
    });
    // o contêiner da resposta sobrevive aos redesenhos: liga arrastar e soltar uma vez só
    if (!box.dataset.soltar) {
      box.dataset.soltar = '1';
      this.wireDrop(box);
    }

    // seletor de comandos e skills
    const toggle = box.querySelector<HTMLButtonElement>('.abrir-comandos')!;
    const panel = box.querySelector<HTMLElement>('.seletor-comandos')!;
    const filter = panel.querySelector<HTMLInputElement>('.filtro-cmd')!;
    const list = panel.querySelector<HTMLElement>('.lista-cmd')!;
    const fonte = panel.querySelector<HTMLElement>('.fonte-cmd')!;
    const draw = () => {
      if (!this.cmds || this.cmds.sessionId !== sessionId) return;
      const shown = filtrar(this.cmds.list, filter.value);
      list.innerHTML = listaHtml(shown);
      fonte.textContent =
        this.cmds.fonte === 'sessao'
          ? 'Os comandos e skills desta conversa. A resposta roda como se você digitasse.'
          : 'Só as suas skills do disco: a ponte desta conversa ainda não mandou a lista dela.';
      list.querySelectorAll<HTMLButtonElement>('.cmd').forEach((b) =>
        b.addEventListener('click', () => {
          const c = shown[Number(b.dataset.i)];
          if (!c) return;
          ta.value = inserirComando(ta.value, c.name);
          this.draft = ta.value;
          this.pickerOpen = false;
          panel.hidden = true;
          toggle.setAttribute('aria-expanded', 'false');
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);
        }),
      );
    };
    const load = async () => {
      if (this.cmds?.sessionId === sessionId) return draw();
      try {
        const r = await api.comandos(sessionId);
        this.cmds = { sessionId, list: r.comandos, fonte: r.fonte };
        draw();
      } catch (err) {
        list.innerHTML = `<li class="vazio">Não deu para ler a lista: ${esc((err as Error).message)}.</li>`;
      }
    };
    toggle.addEventListener('click', () => {
      this.pickerOpen = !this.pickerOpen;
      panel.hidden = !this.pickerOpen;
      toggle.setAttribute('aria-expanded', String(this.pickerOpen));
      if (this.pickerOpen) {
        void load();
        filter.focus();
      }
    });
    filter.addEventListener('input', draw);
    filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        toggle.click();
        toggle.focus();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        list.querySelector<HTMLButtonElement>('.cmd')?.click();
      }
    });
    if (this.pickerOpen) void load();
  }

  /** Liga os botões, caixas e o Outro do formulário da pergunta. */
  private wireQuestion(box: HTMLElement, sessionId: string, refocus: string | null): void {
    const pq = this.ponte?.pergunta;
    const r = this.qDraft;
    if (!pq || !r) return;
    const redraw = (focusSel: string | null) => {
      this.replySig = '';
      this.renderReply();
      if (focusSel) this.el.querySelector<HTMLElement>(`.resposta ${focusSel}`)?.focus();
    };
    box.querySelectorAll<HTMLElement>('.pergunta-sala [data-op]').forEach((el) => {
      const i = Number(el.dataset.q);
      const q = pq.questions[i];
      const o = q?.options[Number(el.dataset.op)];
      if (!q || !o) return;
      el.addEventListener(el instanceof HTMLInputElement ? 'change' : 'click', () => {
        alternar(r, q, i, o.label);
        redraw(`[data-q="${i}"][data-op="${el.dataset.op}"]`);
      });
    });
    box.querySelectorAll<HTMLInputElement>('.pergunta-sala input[data-outro]').forEach((el) => {
      const i = Number(el.dataset.q);
      const q = pq.questions[i];
      if (!q) return;
      el.addEventListener('input', () => {
        const had = r.picks[i]?.escolhas.length ?? 0;
        escreverOutro(r, q, i, el.value);
        // numa pergunta de uma escolha, escrever desmarca a opção: redesenha mantendo o cursor
        if (had && !(r.picks[i]?.escolhas.length ?? 0)) {
          const pos = el.selectionStart;
          redraw(`[data-q="${i}"][data-outro]`);
          const again = this.el.querySelector<HTMLInputElement>(`.resposta [data-q="${i}"][data-outro]`);
          if (again && pos !== null) again.setSelectionRange(pos, pos);
        }
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          void this.submitQuestion(sessionId);
        }
      });
    });
    box.querySelector('.responder-pergunta')?.addEventListener('click', () => void this.submitQuestion(sessionId));
    if (refocus) box.querySelector<HTMLElement>(refocus)?.focus();
  }

  private async submitQuestion(sessionId: string): Promise<void> {
    const pq = this.ponte?.pergunta;
    const r = this.qDraft;
    if (!pq || !r || this.qBusy || pq.toolUseId !== r.toolUseId) return;
    const ready = respostaPronta(r, pq.questions);
    if (!ready.ok) {
      toast(`${ready.erro}.`);
      return;
    }
    this.qBusy = true;
    this.renderReply();
    try {
      await api.responderPergunta(sessionId, pq.toolUseId, ready.respostas);
      toast('Resposta enviada. Ela entra no lugar do diálogo.');
    } catch (err) {
      toast(`Não enviei: ${(err as Error).message}.`, 6000);
    } finally {
      this.qBusy = false;
      await this.loadPonte();
      this.renderReply();
    }
  }

  /** "Entregar agora" numa resposta que está na fila ou aguardando a vez. */
  private async forceDelivery(sessionId: string, id: string): Promise<void> {
    if (!id || this.forcing.has(id)) return;
    this.forcing.add(id);
    this.renderReply();
    try {
      await api.entregarAgora(sessionId, id);
      toast(
        sessaoOcupada(this.ponte?.ocupada, this.session?.state ?? '')
          ? 'Entregando agora: o Claude lê no próximo passo, sem parar o que está fazendo.'
          : 'Entregando agora.',
      );
    } catch (err) {
      toast(`Não deu: ${(err as Error).message}.`, 6000);
    } finally {
      this.forcing.delete(id);
      await this.loadPonte();
      this.renderReply();
    }
  }

  /** Envia o que está na caixa. Depois de enviar, limpa a caixa e deixa o foco nela. */
  private async submitReply(sessionId: string, viaButton: boolean, now = false): Promise<void> {
    const box = this.el.querySelector<HTMLElement>('.resposta');
    const ta = box?.querySelector<HTMLTextAreaElement>('textarea');
    if (!ta || this.sender.busy) return;
    if (this.files.subindo) {
      toast('Espere os anexos terminarem de subir.');
      return;
    }
    const files = this.files.prontos;
    const escolha = escolhaParaEnvio(this.escolha);
    if (!ta.value.trim() && !files.length && !this.escolha.fixar) {
      // Enter numa caixa vazia não faz nada; o botão explica
      if (viaButton) toast('Escreva a resposta antes de enviar.');
      return;
    }
    const btns = () => this.el.querySelectorAll<HTMLButtonElement>('.resposta .enviar, .resposta .enviar-agora');
    btns().forEach((b) => (b.disabled = true));
    this.sendTo = sessionId;
    this.sendFiles = files;
    this.sendNow = now;
    this.sendEscolha = escolha;
    const sent = ta.value;
    const r = await this.sender.submit(sent, files.length > 0 || this.escolha.fixar);
    // a caixa pode ter sido redesenhada enquanto enviava: pega a atual
    const cur = this.el.querySelector<HTMLTextAreaElement>('.resposta textarea');
    btns().forEach((b) => (b.disabled = false));
    if (r.status === 'enviada') {
      // só limpa se a pessoa não começou outra resposta no meio do envio
      if (cur && cur.value === sent) cur.value = '';
      if (this.draft === sent) this.draft = '';
      if (files.length) this.files.clear();
      const soFixar = this.escolha.fixar && !sent.trim() && !files.length;
      // a escolha vale para uma resposta: volta ao padrão (o fixado fica no mod)
      this.escolha = { ...ESCOLHA_PADRAO };
      this.replySig = '';
      this.renderReply();
      toast(
        soFixar
          ? 'Pedido para fixar o modelo enviado. Vale a partir da próxima vez da conversa.'
          : now
          ? 'Enviada para entrar agora: o Claude lê no próximo passo, sem parar o que está fazendo.'
          : files.length
            ? `Resposta e ${files.length} anexo(s) na fila.`
            : 'Resposta na fila. A ponte entrega quando a sessão estiver livre.',
      );
      await this.loadPonte();
      if (this.session?.id === sessionId) this.el.querySelector<HTMLTextAreaElement>('.resposta textarea')?.focus();
    } else if (r.status === 'falhou') {
      toast(`Não enviei: ${r.erro}.`, 6000);
    }
  }
}
