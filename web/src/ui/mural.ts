// Painel do mural de recados: escrever um bilhete curto, escolher a cor, pregar e (opcional) entregar para um
// claudinho da sala. A lista mostra os bilhetes pregados, com "Entregar" e "Tirar do mural".
// Entregar usa o mesmo envio do crachá (deps.entregar chama api.enviarResposta); nada de atalho.

import { CORES_DOS_BILHETES, MAX_BILHETE, NOMES_DAS_CORES, type BilheteSala } from '../mural.ts';
import { esc } from './markdown.ts';

export interface ConversaDoMural {
  id: string;
  nome: string;
}

export interface MuralDeps {
  buscar: () => Promise<BilheteSala[]>;
  pregar: (texto: string, cor: number) => Promise<BilheteSala>;
  tirar: (id: string) => Promise<void>;
  /** manda o texto do bilhete para a conversa (o mesmo envio do crachá) e marca como entregue */
  entregar: (b: BilheteSala, sessionId: string) => Promise<void>;
  /** as conversas da sala agora */
  conversas: () => ConversaDoMural[];
  /** algo mudou (para a sala redesenhar o mural) */
  mudou: (lista: BilheteSala[]) => void;
}

const FOCAVEL = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const hora = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** O contador do bilhete ("12/280"). */
export function contadorDoBilhete(texto: string): string {
  return `${[...texto].length}/${MAX_BILHETE}`;
}

export function opcoesDeConversa(lista: readonly ConversaDoMural[], vazio: string): string {
  return `<option value="">${esc(vazio)}</option>` + lista.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
}

export class MuralPainel {
  private el: HTMLElement;
  private deps: MuralDeps;
  private lista: BilheteSala[] = [];
  private voltaFoco: HTMLElement | null = null;
  private ocupado = false;

  constructor(el: HTMLElement, deps: MuralDeps) {
    this.el = el;
    this.deps = deps;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.fechar();
      } else if (e.key === 'Tab') this.prenderTab(e);
    });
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

  get bilhetes(): BilheteSala[] {
    return this.lista;
  }

  /** A lista mudou por fora (evento do servidor). */
  aplicar(lista: BilheteSala[]): void {
    this.lista = lista;
    if (this.aberto) this.renderLista();
  }

  async carregar(): Promise<void> {
    try {
      this.lista = await this.deps.buscar();
      this.deps.mudou(this.lista);
    } catch {
      /* sem mural: a parede fica vazia */
    }
    if (this.aberto) this.renderLista();
  }

  abrir(): void {
    if (this.aberto) return;
    const ativo = document.activeElement;
    this.voltaFoco = ativo instanceof HTMLElement && ativo !== document.body ? ativo : null;
    this.montar();
    this.el.hidden = false;
    document.getElementById('botao-mural')?.setAttribute('aria-expanded', 'true');
    this.el.querySelector<HTMLTextAreaElement>('textarea')!.focus();
    void this.carregar();
  }

  fechar(): void {
    if (!this.aberto) return;
    this.el.hidden = true;
    document.getElementById('botao-mural')?.setAttribute('aria-expanded', 'false');
    const volta = this.voltaFoco ?? document.getElementById('botao-mural');
    this.voltaFoco = null;
    if (volta?.isConnected) volta.focus({ preventScroll: true });
  }

  private montar(): void {
    const conversas = this.deps.conversas();
    this.el.innerHTML = `
      <div class="painel painel-chamar painel-mural" role="dialog" aria-modal="true" aria-labelledby="mural-titulo">
        <header>
          <h2 id="mural-titulo">Mural de recados</h2>
          <button type="button" class="fechar">Fechar ✕</button>
        </header>
        <form class="chamar-corpo mural-form" novalidate>
          <label class="campo">
            <span>Bilhete</span>
            <textarea name="texto" rows="3" maxlength="${MAX_BILHETE}" aria-describedby="mural-conta" placeholder="Um recado curto"></textarea>
            <small class="conta" id="mural-conta" aria-live="polite">${contadorDoBilhete('')}</small>
          </label>
          <fieldset class="periodo mural-cores">
            <legend>Cor do papel</legend>
            <div class="periodo-opcoes">${CORES_DOS_BILHETES.map(
              (c, i) => `<label><input type="radio" name="cor" value="${i}"${i === 0 ? ' checked' : ''}><span><i class="amostra" style="background:${c}"></i>${NOMES_DAS_CORES[i]}</span></label>`,
            ).join('')}</div>
          </fieldset>
          <label class="campo">
            <span>Entregar para <small>(opcional; vai como resposta para a conversa)</small></span>
            <select name="para">${opcoesDeConversa(conversas, 'Só pregar no mural')}</select>
          </label>
          <p class="chamar-erro" role="alert" hidden></p>
          <footer class="chamar-acoes">
            <button type="button" class="cancelar">Cancelar</button>
            <button type="submit" class="primario mural-ok">Pregar</button>
          </footer>
        </form>
        <section class="mural-lista" aria-labelledby="mural-pregados">
          <h3 id="mural-pregados">No mural</h3>
          <p class="chamar-estado" role="status" aria-live="polite"></p>
          <ul></ul>
        </section>
      </div>`;
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
    q('.fechar').addEventListener('click', () => this.fechar());
    q('.cancelar').addEventListener('click', () => this.fechar());
    const texto = q<HTMLTextAreaElement>('textarea');
    texto.addEventListener('input', () => {
      q('#mural-conta').textContent = contadorDoBilhete(texto.value);
    });
    q<HTMLFormElement>('form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.pregar();
    });
    q('.mural-lista ul').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-acao]');
      if (!btn) return;
      const li = btn.closest<HTMLElement>('li')!;
      const b = this.lista.find((x) => x.id === li.dataset.id);
      if (!b) return;
      if (btn.dataset.acao === 'tirar') void this.tirar(b);
      else {
        const para = li.querySelector<HTMLSelectElement>('select')?.value ?? '';
        if (para) void this.entregar(b, para, li);
      }
    });
    this.renderLista();
  }

  private renderLista(): void {
    const ul = this.el.querySelector<HTMLElement>('.mural-lista ul');
    const estado = this.el.querySelector<HTMLElement>('.mural-lista .chamar-estado');
    if (!ul || !estado) return;
    const conversas = this.deps.conversas();
    estado.textContent = this.lista.length ? `${this.lista.length} ${this.lista.length === 1 ? 'bilhete' : 'bilhetes'} no mural.` : 'Nenhum bilhete no mural.';
    ul.innerHTML = [...this.lista]
      .reverse()
      .map((b) => {
        const entrega = b.entregue
          ? `<p class="mural-entregue">Entregue para ${esc(b.entregue.nome)} em ${esc(hora(b.entregue.em))}</p>`
          : conversas.length
            ? `<div class="mural-entregar"><label class="sr" for="para-${esc(b.id)}">Entregar para</label><select id="para-${esc(b.id)}">${opcoesDeConversa(conversas, 'Entregar para…')}</select><button type="button" data-acao="entregar">Entregar</button></div>`
            : '';
        return `<li data-id="${esc(b.id)}" style="--papel-bilhete:${CORES_DOS_BILHETES[b.cor] ?? CORES_DOS_BILHETES[0]}">
          <p class="mural-texto">${esc(b.texto)}</p>
          <p class="mural-quando">Pregado em ${esc(hora(b.criadoEm))}</p>
          ${entrega}
          <button type="button" data-acao="tirar" class="mural-tirar">Tirar do mural</button>
        </li>`;
      })
      .join('');
  }

  private erro(msg: string): void {
    const p = this.el.querySelector<HTMLElement>('.chamar-erro');
    if (!p) return;
    p.textContent = msg;
    p.hidden = !msg;
  }

  private async pregar(): Promise<void> {
    if (this.ocupado) return;
    const form = this.el.querySelector<HTMLFormElement>('form')!;
    const texto = form.querySelector<HTMLTextAreaElement>('textarea')!.value.trim();
    if (!texto) {
      this.erro('Escreva o bilhete.');
      return;
    }
    const cor = Number(form.querySelector<HTMLInputElement>('input[name=cor]:checked')?.value ?? 0);
    const para = form.querySelector<HTMLSelectElement>('select[name=para]')!.value;
    this.ocupado = true;
    this.erro('');
    const ok = form.querySelector<HTMLButtonElement>('.mural-ok')!;
    ok.disabled = true;
    try {
      const b = await this.deps.pregar(texto, cor);
      this.lista = [...this.lista.filter((x) => x.id !== b.id), b];
      form.querySelector<HTMLTextAreaElement>('textarea')!.value = '';
      this.el.querySelector('#mural-conta')!.textContent = contadorDoBilhete('');
      if (para) {
        try {
          await this.deps.entregar(b, para);
        } catch (err) {
          this.erro(`Pregado, mas não entreguei: ${(err as Error).message}.`);
        }
      }
      await this.carregar();
    } catch (err) {
      this.erro(`Não preguei: ${(err as Error).message}.`);
    } finally {
      this.ocupado = false;
      ok.disabled = false;
    }
  }

  private async tirar(b: BilheteSala): Promise<void> {
    try {
      await this.deps.tirar(b.id);
      this.lista = this.lista.filter((x) => x.id !== b.id);
      this.deps.mudou(this.lista);
      this.renderLista();
      this.el.querySelector<HTMLElement>('textarea')?.focus();
    } catch (err) {
      this.erro(`Não tirei: ${(err as Error).message}.`);
    }
  }

  private async entregar(b: BilheteSala, para: string, li: HTMLElement): Promise<void> {
    const btn = li.querySelector<HTMLButtonElement>('button[data-acao=entregar]');
    if (btn) btn.disabled = true;
    try {
      await this.deps.entregar(b, para);
      await this.carregar();
    } catch (err) {
      this.erro(`Não entreguei: ${(err as Error).message}.`);
      if (btn) btn.disabled = false;
    }
  }

  private prenderTab(e: KeyboardEvent): void {
    const dialogo = this.el.querySelector<HTMLElement>('[role=dialog]');
    if (!dialogo) return;
    const visivel = (x: HTMLElement) => x.offsetParent !== null || x === document.activeElement;
    const radios = [...dialogo.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    const marcado = radios.find((r) => r.checked) ?? radios[0];
    const lista = [...dialogo.querySelectorAll<HTMLElement>(FOCAVEL)].filter((x) => visivel(x) && ((x as HTMLInputElement).type !== 'radio' || x === marcado));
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
