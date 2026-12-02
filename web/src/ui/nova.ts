// Aba "Conversa nova" do diálogo Chamar: a conversa nasce no app desktop do Claude, na pasta escolhida,
// e a sala chama ela sozinha quando a primeira mensagem criar a sessão.
// Um campo só serve de filtro e de caminho: escolher uma pasta da lista põe o caminho nele.

import { MAX_NOME } from '../../../shared/ponte-lista.ts';
import { esc } from './markdown.ts';
import { haQuantoTempo, pastaCurta } from './chamar.ts';

export interface PastaConhecida {
  pasta: string;
  lastActivity: number;
}

/** O que o servidor diz do pedido em andamento e do último resultado. */
export interface EstadoNovaSala {
  pedido?: { pasta: string; nome?: string; pedidoEm: number; expiraEm: number };
  resultado?: { tipo: 'entrou'; id: string; rotulo: string; em: number } | { tipo: 'expirou' | 'falhou'; erro?: string; em: number };
}

/** pasta em pixel, no traço da sala */
const ICONE_PASTA =
  '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" shape-rendering="crispEdges"><path d="M1 3h5l1 1h8v9H1z" fill="#f2c14e"/><path d="M1 3h5v1h1v1h8v1H2v7H1zM15 5h1v9H1v-1h14z" fill="#1d1521"/><path d="M2 6h13v1H2z" fill="#fffaf0"/></svg>';

export interface NovaDeps {
  pastas: () => Promise<PastaConhecida[]>;
  estado: () => Promise<EstadoNovaSala>;
  abrir: (pasta: string, nome: string | undefined, primeira: string | undefined) => Promise<EstadoNovaSala>;
  cancelar: () => Promise<EstadoNovaSala>;
  /** a janela de pastas do Windows; null = cancelou */
  escolherPasta?: () => Promise<string | null>;
  /** a conversa nova abre no app desktop pelo link claude://, que só funciona no Windows; texto = desligada */
  indisponivel?: string;
  fechar: () => void;
}

/** O aviso da aba quando a conversa nova não funciona neste sistema. */
export const NOVA_SO_WINDOWS =
  'A conversa nova pelo app só funciona no Windows. Neste computador, abra a conversa no Claude e digite /sala-dos-claudinhos nela, ou use a aba Conversa deste PC.';

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\//g, '\\');

/** Filtra as pastas por trecho do caminho; um caminho igual a uma da lista mostra só ela. */
export function filtrarPastas(list: readonly PastaConhecida[], termo: string): PastaConhecida[] {
  const palavras = fold(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return [...list];
  return list.filter((p) => palavras.every((w) => fold(p.pasta).includes(w)));
}

export function pastasHtml(list: readonly PastaConhecida[], escolhida: string, agora: number): string {
  return list
    .map((p) => {
      const nome = p.pasta.split(/[\\/]/).filter(Boolean).pop() ?? p.pasta;
      return `<li><label class="candidata"><input type="radio" name="pasta-nova" value="${esc(p.pasta)}"${p.pasta === escolhida ? ' checked' : ''}>
        <span class="c-titulo">${esc(nome)}</span>
        <span class="c-linha"><span class="c-pasta mono" title="${esc(p.pasta)}">${esc(pastaCurta(p.pasta))}</span><span class="c-quando">${esc(haQuantoTempo(p.lastActivity, agora))}</span></span>
      </label></li>`;
    })
    .join('');
}

export type FaseNova = 'escolher' | 'esperando' | 'entrou';

export function faseDe(e: EstadoNovaSala): FaseNova {
  if (e.pedido) return 'esperando';
  if (e.resultado?.tipo === 'entrou') return 'entrou';
  return 'escolher';
}

/** Quanto falta para a espera acabar sozinha. */
export function textoPrazo(expiraEm: number, agora: number): string {
  const min = Math.max(0, Math.ceil((expiraEm - agora) / 60_000));
  return min <= 1 ? 'A espera acaba em 1 min.' : `A espera acaba em ${min} min.`;
}

/** Aviso sobre o último pedido que não deu certo (na fase de escolher). */
export function avisoDoResultado(e: EstadoNovaSala): string {
  if (e.resultado?.tipo === 'expirou') return 'O tempo de espera acabou. Abra de novo se ainda quiser.';
  if (e.resultado?.tipo === 'falhou') return `A conversa nasceu, mas não entrou na sala: ${e.resultado.erro ?? 'erro'}.`;
  return '';
}

export function avisoEntrou(rotulo: string): string {
  return `Conversa nova entrou na sala: “${rotulo}”.`;
}

export class NovaAba {
  private el: HTMLElement;
  private deps: NovaDeps;
  private estado: EstadoNovaSala = {};
  private fase: FaseNova | null = null;
  private pastas: PastaConhecida[] = [];
  private lendo = false;
  private erroLeitura = '';
  /** a primeira mensagem do último pedido (para o "Abrir de novo") */
  private primeira: string | undefined;
  private enviando = false;
  private timer: number | null = null;
  /** o resultado "entrou" já visto some ao começar outra */
  private esquecerAte = 0;

  constructor(el: HTMLElement, deps: NovaDeps) {
    this.el = el;
    this.deps = deps;
  }

  get esperando(): boolean {
    return !!this.estado.pedido;
  }

  /** Abriu o diálogo: lê o estado (uma espera pode estar em andamento) e as pastas. */
  async iniciar(): Promise<EstadoNovaSala> {
    this.fase = null;
    this.enviando = false;
    try {
      const e = await this.deps.estado();
      // sucesso de muito tempo atrás não volta a aparecer
      if (e.resultado && !e.pedido && Date.now() - e.resultado.em > 120_000) this.esquecerAte = e.resultado.em;
      this.aplicar(e);
    } catch {
      this.aplicar({});
    }
    void this.lerPastas();
    return this.estado;
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Estado novo (da rota ou do evento ponte-nova). */
  aplicar(e: EstadoNovaSala): void {
    if (e.resultado && e.resultado.em <= this.esquecerAte && !e.pedido) e = { ...e, resultado: undefined };
    this.estado = e;
    const fase = faseDe(e);
    if (fase !== this.fase) {
      const tinhaFoco = this.el.contains(document.activeElement);
      this.fase = fase;
      this.montar();
      if (tinhaFoco) this.focar();
    } else if (fase === 'esperando') this.renderEspera();
    else if (fase === 'escolher') this.renderAviso();
    // enquanto espera, confere de tempos em tempos (o evento também avisa)
    if (fase === 'esperando' && !this.timer) {
      this.timer = window.setInterval(() => this.deps.estado().then((x) => this.aplicar(x), () => {}), 3000);
    } else if (fase !== 'esperando') this.parar();
  }

  /** Foco no primeiro campo útil da fase. */
  focar(): void {
    const alvo =
      this.fase === 'escolher' ? this.el.querySelector<HTMLElement>('[name=caminho-nova]') : this.el.querySelector<HTMLElement>('.nova-principal');
    alvo?.focus({ preventScroll: true });
  }

  private async lerPastas(): Promise<void> {
    this.lendo = true;
    this.erroLeitura = '';
    this.renderPastas();
    try {
      this.pastas = await this.deps.pastas();
    } catch (err) {
      this.pastas = [];
      this.erroLeitura = (err as Error).message;
    }
    this.lendo = false;
    this.renderPastas();
  }

  private montar(): void {
    this.parar();
    if (this.fase === 'escolher') this.montarEscolher();
    else if (this.fase === 'esperando') this.montarEspera();
    else this.montarEntrou();
  }

  private montarEscolher(): void {
    if (this.deps.indisponivel) {
      this.el.innerHTML = `<div class="nova-espera"><p class="nova-intro" role="status"></p>
        <footer class="chamar-acoes"><button type="button" class="primario nova-cancelar">Fechar</button></footer></div>`;
      this.el.querySelector<HTMLElement>('.nova-intro')!.textContent = this.deps.indisponivel;
      this.el.querySelector('.nova-cancelar')!.addEventListener('click', () => this.deps.fechar());
      return;
    }
    this.el.innerHTML = `<form class="nova-form" novalidate>
        <p class="nova-intro">Abre uma conversa nova no app do Claude, na pasta, com a primeira mensagem já escrita. Aperte Enter lá e ela entra na sala.</p>
        <p class="nova-aviso" role="status" hidden></p>
        <label class="campo">
          <span>Pasta</span>
          <span class="caminho-linha">
            <input type="text" name="caminho-nova" placeholder="Escolha abaixo ou cole o caminho" autocomplete="off" spellcheck="false" aria-describedby="nova-estado">
            ${this.deps.escolherPasta ? `<button type="button" class="nova-explorer" title="Escolher a pasta no Explorer" aria-label="Escolher a pasta no Explorer">${ICONE_PASTA}</button>` : ''}
          </span>
        </label>
        <p class="nova-estado" id="nova-estado" role="status" aria-live="polite"></p>
        <div class="candidatas-caixa" role="radiogroup" aria-label="Pastas de trabalho conhecidas"><ul class="pastas-nova"></ul></div>
        <label class="campo">
          <span>Nome curto <small>(opcional)</small></span>
          <input type="text" name="nome-nova" maxlength="${MAX_NOME}" autocomplete="off" placeholder="Como aparece no crachá">
        </label>
        <label class="campo">
          <span>Primeira mensagem <small>(opcional)</small></span>
          <textarea name="primeira-nova" rows="2" maxlength="2000" placeholder="Oi! Esta conversa foi aberta pela Sala dos Claudinhos."></textarea>
        </label>
        <p class="nova-erro" role="alert" hidden></p>
        <footer class="chamar-acoes">
          <button type="button" class="nova-cancelar">Cancelar</button>
          <button type="submit" class="primario nova-abrir" disabled>Abrir no app</button>
        </footer>
      </form>`;
    const q = <T extends HTMLElement>(sel: string) => this.el.querySelector<T>(sel)!;
    const caminho = q<HTMLInputElement>('[name=caminho-nova]');
    caminho.addEventListener('input', () => {
      this.renderPastas();
      this.atualizarBotao();
    });
    q('.pastas-nova').addEventListener('change', (e) => {
      const r = e.target as HTMLInputElement;
      if (r.name !== 'pasta-nova') return;
      caminho.value = r.value;
      this.atualizarBotao();
      this.renderEstadoPastas();
    });
    this.el.querySelector('.nova-explorer')?.addEventListener('click', () => void this.pelaJanela(caminho));
    q('.nova-cancelar').addEventListener('click', () => this.deps.fechar());
    q<HTMLFormElement>('form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.abrir();
    });
    this.renderAviso();
    this.renderPastas();
  }

  private montarEspera(): void {
    this.el.innerHTML = `<div class="nova-espera">
        <p class="nova-titulo" role="status">Agora aperte Enter na conversa nova do app…</p>
        <p class="nova-pasta">Pasta: <code class="mono"></code></p>
        <p class="nova-dica">A primeira mensagem já está escrita lá. Enviou, ela entra na sala sozinha.</p>
        <p class="nova-prazo"></p>
        <p class="nova-erro" role="alert" hidden></p>
        <footer class="chamar-acoes">
          <button type="button" class="nova-desistir">Cancelar espera</button>
          <button type="button" class="nova-principal nova-de-novo">Abrir de novo</button>
        </footer>
      </div>`;
    this.el.querySelector('.nova-desistir')!.addEventListener('click', () => void this.desistir());
    this.el.querySelector('.nova-de-novo')!.addEventListener('click', () => {
      const p = this.estado.pedido;
      if (p) void this.enviar(p.pasta, p.nome, this.primeira);
    });
    this.renderEspera();
  }

  private montarEntrou(): void {
    const r = this.estado.resultado;
    const rotulo = r?.tipo === 'entrou' ? r.rotulo : '';
    this.el.innerHTML = `<div class="nova-espera nova-ok">
        <p class="nova-titulo" role="status">${esc(avisoEntrou(rotulo))}</p>
        <p class="nova-dica">Ela aparece num claudinho em alguns segundos.</p>
        <footer class="chamar-acoes">
          <button type="button" class="nova-outra">Outra conversa nova</button>
          <button type="button" class="primario nova-principal nova-fechar">Fechar</button>
        </footer>
      </div>`;
    this.el.querySelector('.nova-fechar')!.addEventListener('click', () => this.deps.fechar());
    this.el.querySelector('.nova-outra')!.addEventListener('click', () => {
      this.esquecerAte = this.estado.resultado?.em ?? Date.now();
      this.aplicar({});
      this.focar();
    });
  }

  private renderEspera(): void {
    const p = this.estado.pedido;
    if (!p) return;
    const code = this.el.querySelector<HTMLElement>('.nova-pasta code');
    if (code) code.textContent = p.pasta;
    const prazo = this.el.querySelector<HTMLElement>('.nova-prazo');
    if (prazo) prazo.textContent = textoPrazo(p.expiraEm, Date.now());
    this.el.querySelectorAll<HTMLButtonElement>('.nova-espera button').forEach((b) => (b.disabled = this.enviando));
  }

  private renderAviso(): void {
    const p = this.el.querySelector<HTMLElement>('.nova-aviso');
    if (!p) return;
    const t = avisoDoResultado(this.estado);
    p.textContent = t;
    p.hidden = !t;
  }

  private caminho(): string {
    return this.el.querySelector<HTMLInputElement>('[name=caminho-nova]')?.value.trim() ?? '';
  }

  private visiveis(): PastaConhecida[] {
    const c = this.caminho();
    // caminho igual a uma pasta da lista (escolhida ou colada): mostra todas, com ela marcada
    if (this.pastas.some((p) => p.pasta === c)) return this.pastas;
    return filtrarPastas(this.pastas, c);
  }

  private renderPastas(): void {
    const ul = this.el.querySelector<HTMLElement>('.pastas-nova');
    if (!ul) return;
    ul.innerHTML = this.lendo || this.erroLeitura ? '' : pastasHtml(this.visiveis(), this.caminho(), Date.now());
    this.renderEstadoPastas();
    this.atualizarBotao();
  }

  private renderEstadoPastas(): void {
    const st = this.el.querySelector<HTMLElement>('.nova-estado');
    if (!st) return;
    const n = this.visiveis().length;
    st.textContent = this.lendo
      ? 'Lendo as pastas…'
      : this.erroLeitura
        ? `Não deu para ler as pastas: ${this.erroLeitura}. Cole o caminho.`
        : !this.pastas.length
          ? 'Nenhuma pasta conhecida. Cole o caminho.'
          : n
            ? `${n} ${n === 1 ? 'pasta' : 'pastas'}.`
            : 'Nenhuma pasta da lista com isso. Vale o caminho digitado.';
  }

  private atualizarBotao(): void {
    const b = this.el.querySelector<HTMLButtonElement>('.nova-abrir');
    if (!b) return;
    b.disabled = this.enviando || !this.caminho();
    b.textContent = this.enviando ? 'Abrindo…' : 'Abrir no app';
  }

  private erro(msg: string): void {
    const p = this.el.querySelector<HTMLElement>('.nova-erro');
    if (!p) return;
    p.textContent = msg;
    p.hidden = !msg;
  }

  /** Abre a janela de pastas do Windows e põe o caminho escolhido no campo. */
  private async pelaJanela(caminho: HTMLInputElement): Promise<void> {
    const b = this.el.querySelector<HTMLButtonElement>('.nova-explorer');
    if (!b || !this.deps.escolherPasta || b.disabled) return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    this.erro('');
    try {
      const pasta = await this.deps.escolherPasta();
      if (pasta && caminho.isConnected) {
        caminho.value = pasta;
        caminho.dispatchEvent(new Event('input', { bubbles: true }));
      }
    } catch (err) {
      this.erro(`Não abri a janela de pastas: ${(err as Error).message}.`);
    } finally {
      if (b.isConnected) {
        b.disabled = false;
        b.removeAttribute('aria-busy');
        (caminho.value ? caminho : b).focus();
      }
    }
  }

  private async abrir(): Promise<void> {
    const pasta = this.caminho();
    if (!pasta) return;
    const nome = this.el.querySelector<HTMLInputElement>('[name=nome-nova]')?.value.trim() || undefined;
    const primeira = this.el.querySelector<HTMLTextAreaElement>('[name=primeira-nova]')?.value.trim() || undefined;
    await this.enviar(pasta, nome, primeira);
  }

  private async enviar(pasta: string, nome: string | undefined, primeira: string | undefined): Promise<void> {
    if (this.enviando) return;
    this.primeira = primeira;
    this.enviando = true;
    this.erro('');
    this.atualizarBotao();
    this.renderEspera();
    try {
      const e = await this.deps.abrir(pasta, nome, primeira);
      this.enviando = false;
      this.aplicar(e);
      this.focar();
    } catch (err) {
      this.enviando = false;
      this.erro(`Não abri: ${(err as Error).message}.`);
      this.atualizarBotao();
      this.renderEspera();
    }
  }

  private async desistir(): Promise<void> {
    try {
      this.aplicar(await this.deps.cancelar());
      this.focar();
    } catch (err) {
      this.erro(`Não cancelei: ${(err as Error).message}.`);
    }
  }
}
