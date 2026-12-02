// Barra de controles recolhível: fechada, é só um botão no canto de baixo à direita; aberta, mostra as
// opções de sempre à esquerda dele. Fecha pelo mesmo botão, pelo Esc ou num clique fora. Lembra o
// estado no navegador (sala.barra.aberta) e avisa a sala quando o tamanho dela muda.

export const CHAVE_BARRA = 'sala.barra.aberta';

/** Painéis abertos pela barra: clicar neles não conta como clicar fora. */
const PAINEIS_DA_BARRA = ['#consumo', '#dia', '#chamar', '#mural', '#ajustes'];

/** Aberta só se o navegador guardou "1"; sem armazenamento (aba anônima, bloqueado), fechada. */
export function lerBarraAberta(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(CHAVE_BARRA) === '1';
  } catch {
    return false;
  }
}

export function gravarBarraAberta(storage: Pick<Storage, 'setItem'> | null, aberta: boolean): void {
  try {
    storage?.setItem(CHAVE_BARRA, aberta ? '1' : '0');
  } catch {
    // sem armazenamento: vale só até recarregar
  }
}

function armazenamento(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export class BarraRecolhivel {
  private readonly nav: HTMLElement;
  private readonly aoMudar: () => void;
  private readonly botao: HTMLButtonElement;
  private readonly opcoes: HTMLElement;
  private fechando: number | null = null;
  aberta = false;

  /** `aoMudar` roda depois que a barra já está no tamanho novo (aberta ou recolhida). */
  constructor(nav: HTMLElement, aoMudar: () => void) {
    this.nav = nav;
    this.aoMudar = aoMudar;
    this.botao = nav.querySelector('#botao-barra') as HTMLButtonElement;
    this.opcoes = nav.querySelector('#barra-opcoes') as HTMLElement;
    this.aplicar(lerBarraAberta(armazenamento()));
    this.botao.addEventListener('click', () => this.alternar());
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !this.aberta || ev.defaultPrevented) return;
      // o Esc de um painel ou do crachá é deles; aqui só com o foco na barra ou solto na página
      const foco = document.activeElement;
      if (foco && foco !== document.body && !this.nav.contains(foco) && foco.id !== 'sala') return;
      ev.preventDefault();
      if (this.opcoes.contains(foco)) this.botao.focus();
      this.fechar();
    });
    document.addEventListener('pointerdown', (ev) => {
      if (!this.aberta) return;
      const alvo = ev.target as Element | null;
      if (!alvo || this.nav.contains(alvo) || PAINEIS_DA_BARRA.some((s) => alvo.closest(s))) return;
      this.fechar();
    });
  }

  alternar(): void {
    if (this.aberta) this.fechar();
    else this.abrir();
  }

  /** Abre já no tamanho cheio (só as opções animam por dentro) e o foco fica no botão. */
  abrir(): void {
    if (this.aberta) return;
    this.cancelarFechamento();
    this.aplicar(true);
    gravarBarraAberta(armazenamento(), true);
    this.aoMudar();
  }

  /** Fecha depois da animação de saída (sem animação no movimento reduzido). */
  fechar(): void {
    if (!this.aberta) return;
    this.aberta = false;
    this.botao.setAttribute('aria-expanded', 'false');
    this.botao.title = 'Mostrar os controles da sala';
    gravarBarraAberta(armazenamento(), false);
    const calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calmo) {
      this.aplicar(false);
      this.aoMudar();
      return;
    }
    this.opcoes.classList.add('saindo');
    this.fechando = window.setTimeout(() => {
      this.fechando = null;
      this.aplicar(false);
      this.aoMudar();
    }, 140);
  }

  private cancelarFechamento(): void {
    if (this.fechando === null) return;
    clearTimeout(this.fechando);
    this.fechando = null;
  }

  private aplicar(aberta: boolean): void {
    this.aberta = aberta;
    this.opcoes.hidden = !aberta;
    this.opcoes.classList.remove('saindo');
    this.nav.classList.toggle('aberta', aberta);
    this.botao.setAttribute('aria-expanded', String(aberta));
    this.botao.title = aberta ? 'Recolher os controles da sala' : 'Mostrar os controles da sala';
  }
}
