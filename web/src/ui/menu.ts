// Menu do botão direito em cima de um claudinho (ou de um agente secreto). Só enfeite e atalhos: o que mexe na
// sessão (apelido, tirar da sala) abre o crachá, que já tem a confirmação. Aqui fica a montagem das opções (pura)
// e a janelinha acessível (role=menu, setas, Enter, Esc, foco de volta).

export type AcaoClaudinho = 'cracha' | 'apelido' | 'chapeu' | 'carinho' | 'cafe' | 'acordar' | 'sofa' | 'mesa' | 'tirar';
export type AcaoAgente = 'carinho' | 'acordar' | 'dossie';

export interface OpcaoMenu<A extends string = string> {
  acao: A;
  rotulo: string;
  /** linha antes desta opção (separa os grupos) */
  separar?: boolean;
  /** mexe na sessão (vai para a confirmação do crachá) */
  perigo?: boolean;
}

/** O que importa do claudinho para montar o menu. */
export interface EstadoDoClaudinho {
  /** chapéu na cabeça agora */
  chapeu: boolean;
  bravo: boolean;
  /** dormindo ou de folga no sofá */
  dormindo: boolean;
  noSofa: boolean;
  naMesa: boolean;
  /** tem mesa dele na sala */
  temMesa: boolean;
  /** a sala tem sofá */
  temSofa: boolean;
  /** no colo, caindo, atrás do chapéu ou saindo: não dá para mandar andar */
  ocupado: boolean;
  /** o crachá deixa mudar o apelido / tirar da sala (a demonstração não deixa) */
  podeRenomear: boolean;
  podeTirar: boolean;
}

export function opcoesDoClaudinho(e: EstadoDoClaudinho): OpcaoMenu<AcaoClaudinho>[] {
  const l: OpcaoMenu<AcaoClaudinho>[] = [{ acao: 'cracha', rotulo: 'Abrir crachá' }];
  if (e.podeRenomear) l.push({ acao: 'apelido', rotulo: 'Mudar apelido' });
  const enfeites: OpcaoMenu<AcaoClaudinho>[] = [];
  if (e.chapeu && !e.ocupado) enfeites.push({ acao: 'chapeu', rotulo: 'Tirar o chapéu' });
  enfeites.push({ acao: 'carinho', rotulo: e.bravo ? 'Fazer carinho (acalma)' : 'Fazer carinho' });
  if (!e.ocupado) enfeites.push({ acao: 'cafe', rotulo: 'Dar um café' });
  enfeites.push({ acao: 'acordar', rotulo: e.dormindo ? 'Acordar' : 'Chacoalhar' });
  if (!e.ocupado && e.temSofa && !e.noSofa) enfeites.push({ acao: 'sofa', rotulo: 'Mandar para o sofá' });
  if (!e.ocupado && e.temMesa && !e.naMesa) enfeites.push({ acao: 'mesa', rotulo: 'Voltar para a mesa' });
  enfeites[0].separar = true;
  l.push(...enfeites);
  if (e.podeTirar) l.push({ acao: 'tirar', rotulo: 'Tirar da sala…', separar: true, perigo: true });
  return l;
}

export function opcoesDoAgente(bravo: boolean): OpcaoMenu<AcaoAgente>[] {
  return [
    { acao: 'carinho', rotulo: bravo ? 'Fazer carinho (acalma)' : 'Fazer carinho' },
    { acao: 'acordar', rotulo: 'Chacoalhar' },
    { acao: 'dossie', rotulo: 'Abrir o dossiê', separar: true },
  ];
}

export type AcaoBola = 'lixeira' | 'guardar';
export type AcaoLixeira = 'guardar' | 'tirar';

/** Menu da bolinha de papel (na sala). */
export function opcoesDaBola(): OpcaoMenu<AcaoBola>[] {
  return [
    { acao: 'lixeira', rotulo: 'Jogar na lixeira' },
    { acao: 'guardar', rotulo: 'Mandar alguém guardar' },
  ];
}

/** Menu da lixeira: guardar a bolinha quando ela está na sala; tirar uma quando está guardada. */
export function opcoesDaLixeira(bolaFora: boolean): OpcaoMenu<AcaoLixeira>[] {
  return bolaFora ? [{ acao: 'guardar', rotulo: 'Guardar a bolinha' }] : [{ acao: 'tirar', rotulo: 'Tirar uma bolinha' }];
}

/** Próximo índice com as setas (dá a volta nas pontas). */
export function proximo(i: number, n: number, tecla: string): number {
  if (n <= 0) return -1;
  switch (tecla) {
    case 'ArrowDown':
      return (i + 1) % n;
    case 'ArrowUp':
      return (i - 1 + n) % n;
    case 'Home':
      return 0;
    case 'End':
      return n - 1;
    default:
      return i;
  }
}

/** Posição do menu: no ponto pedido, sem sair da janela (margem de 8 px). */
export function posicionar(x: number, y: number, w: number, h: number, vw: number, vh: number, m = 8): { x: number; y: number } {
  const nx = x + w + m > vw ? Math.max(m, x - w) : x;
  const ny = y + h + m > vh ? Math.max(m, vh - h - m) : y;
  return { x: Math.max(m, nx), y: Math.max(m, ny) };
}

// ---------------------------------------------------------------------------
// A janelinha

export class MenuSala {
  private readonly el: HTMLDivElement;
  private itens: HTMLButtonElement[] = [];
  private voltar: HTMLElement | null = null;
  private escolher: ((acao: string) => void) | null = null;

  constructor(parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'menu-sala';
    this.el.setAttribute('role', 'menu');
    this.el.hidden = true;
    parent.appendChild(this.el);
    this.el.addEventListener('keydown', (e) => this.tecla(e));
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    // clicar fora fecha (sem engolir o clique: ele segue para onde foi)
    document.addEventListener('pointerdown', (e) => {
      if (!this.el.hidden && e.target instanceof Node && !this.el.contains(e.target)) this.fechar(false);
    }, true);
    window.addEventListener('resize', () => this.fechar(false));
    window.addEventListener('blur', () => this.fechar(false));
  }

  get aberto(): boolean {
    return !this.el.hidden;
  }

  /** Abre em (x, y), px CSS da janela. `titulo` é o nome de quem (lido pelo leitor de tela e mostrado no alto). */
  abrir<A extends string>(titulo: string, opcoes: OpcaoMenu<A>[], x: number, y: number, escolher: (acao: A) => void): void {
    if (!this.aberto) {
      const ativo = document.activeElement;
      this.voltar = ativo instanceof HTMLElement && ativo !== document.body ? ativo : null;
    }
    this.escolher = escolher as (acao: string) => void;
    this.el.setAttribute('aria-label', `Ações de ${titulo}`);
    this.el.replaceChildren();
    const topo = document.createElement('div');
    topo.className = 'menu-sala-titulo';
    topo.setAttribute('role', 'presentation');
    topo.textContent = titulo;
    this.el.appendChild(topo);
    this.itens = opcoes.map((o) => {
      if (o.separar) {
        const sep = document.createElement('div');
        sep.className = 'menu-sala-sep';
        sep.setAttribute('role', 'separator');
        this.el.appendChild(sep);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.tabIndex = -1;
      b.textContent = o.rotulo;
      if (o.perigo) b.classList.add('perigo');
      b.addEventListener('click', () => this.escolha(o.acao));
      b.addEventListener('pointermove', () => b.focus({ preventScroll: true }));
      this.el.appendChild(b);
      return b;
    });
    this.el.hidden = false;
    this.el.style.left = '0px';
    this.el.style.top = '0px';
    const r = this.el.getBoundingClientRect();
    const p = posicionar(x, y, r.width, r.height, window.innerWidth, window.innerHeight);
    this.el.style.left = `${Math.round(p.x)}px`;
    this.el.style.top = `${Math.round(p.y)}px`;
    this.itens[0]?.focus({ preventScroll: true });
  }

  /** Fecha; `foco`: devolve o foco para onde estava antes de abrir. */
  fechar(foco = true): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.el.replaceChildren();
    this.itens = [];
    this.escolher = null;
    const back = this.voltar;
    this.voltar = null;
    if (foco && back?.isConnected) back.focus({ preventScroll: true });
    else if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  private escolha(acao: string): void {
    const f = this.escolher;
    this.fechar(true);
    f?.(acao);
  }

  private tecla(e: KeyboardEvent): void {
    const i = this.itens.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.fechar(true);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      this.fechar(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      this.itens[proximo(i < 0 ? (e.key === 'ArrowUp' ? 0 : -1) : i, this.itens.length, e.key)]?.focus({ preventScroll: true });
    } else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) {
      e.preventDefault();
      this.itens[i].click();
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      // primeira letra: pula para a próxima opção que começa com ela
      const k = e.key.toLocaleLowerCase('pt-BR');
      const n = this.itens.length;
      for (let d = 1; d <= n; d++) {
        const j = (Math.max(i, 0) + d) % n;
        if (this.itens[j].textContent?.toLocaleLowerCase('pt-BR').startsWith(k)) {
          this.itens[j].focus({ preventScroll: true });
          break;
        }
      }
    }
  }
}
