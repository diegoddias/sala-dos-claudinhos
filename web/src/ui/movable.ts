// Moldura móvel da janela do crachá: arrastar pela barra, redimensionar pela borda direita, de baixo
// e pelo canto, lembrar posição e tamanho (localStorage) e "centralizar". As contas ficam em geometry.ts.
//
// No celular (tela com menos de 640 px) nada disso vale: a janela ocupa a largura toda, pelo CSS.

import {
  centered,
  fitGeo,
  isMobile,
  loadSaved,
  moveGeo,
  resizeGeo,
  restoreGeo,
  saveGeo,
  type Geo,
  type ResizeDir,
  type Viewport,
} from './geometry.ts';

const SNAP_MS = 180;

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const viewport = (): Viewport => ({ w: window.innerWidth, h: window.innerHeight });
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class JanelaMovel {
  private win: HTMLElement;
  private geo: Geo | null = null;
  private open = false;
  private snapTimer: number | null = null;

  constructor(win: HTMLElement) {
    this.win = win;
    window.addEventListener('resize', () => {
      if (this.open) this.apply(this.geo ? fitGeo(this.geo, viewport()) : null, false);
    });
  }

  /** Chamado ao abrir: volta para onde estava da última vez (em qualquer conversa). */
  onOpen(): void {
    this.open = true;
    this.apply(restoreGeo(loadSaved(storage()), viewport()), false);
  }

  /** Chamado ao fechar: guarda posição e tamanho. */
  onClose(): void {
    this.open = false;
    if (this.geo && !isMobile(viewport())) saveGeo(storage(), this.geo);
  }

  /** Volta ao meio da tela no tamanho padrão. */
  center(): void {
    const g = centered(viewport());
    this.apply(g, true);
    saveGeo(storage(), g);
  }

  /**
   * Põe a barra de arrastar, o botão de centralizar e as alças de redimensionar.
   * Chamado depois de cada redesenho da janela (o conteúdo é trocado por inteiro).
   */
  decorate(): void {
    this.win.classList.add('movel');
    const bar = this.win.querySelector<HTMLElement>('.gaveta-topo');
    if (bar && !bar.querySelector('.centralizar')) {
      bar.title = 'Arraste para mover · clique duplo para centralizar';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'centralizar';
      btn.textContent = 'Centralizar';
      btn.title = 'Voltar para o meio da tela, no tamanho padrão';
      btn.addEventListener('click', () => this.center());
      const fechar = bar.querySelector('.fechar');
      const grupo = document.createElement('span');
      grupo.className = 'botoes-topo';
      grupo.append(btn);
      if (fechar) grupo.append(fechar);
      bar.append(grupo);
      bar.addEventListener('pointerdown', (e) => this.startDrag(e, bar));
      bar.addEventListener('dblclick', (e) => {
        if (!(e.target as Element).closest('button')) this.center();
      });
    }
    for (const dir of ['direita', 'baixo', 'canto'] as ResizeDir[]) {
      if (this.win.querySelector(`.alca-${dir}`)) continue;
      const h = document.createElement('div');
      h.className = `alca alca-${dir}`;
      h.setAttribute('aria-hidden', 'true');
      h.addEventListener('pointerdown', (e) => this.startResize(e, dir, h));
      this.win.append(h);
    }
  }

  private apply(g: Geo | null, snap: boolean): void {
    if (!g || isMobile(viewport())) {
      // celular: o CSS manda (largura toda, sem arrastar)
      this.win.style.removeProperty('left');
      this.win.style.removeProperty('top');
      this.win.style.removeProperty('width');
      this.win.style.removeProperty('height');
      this.win.classList.remove('solta');
      if (g) this.geo = g;
      return;
    }
    this.geo = g;
    if (snap && !reduceMotion()) {
      this.win.classList.add('encaixando');
      if (this.snapTimer) clearTimeout(this.snapTimer);
      this.snapTimer = window.setTimeout(() => this.win.classList.remove('encaixando'), SNAP_MS);
    }
    this.win.classList.add('solta');
    this.win.style.left = `${g.x}px`;
    this.win.style.top = `${g.y}px`;
    this.win.style.width = `${g.w}px`;
    this.win.style.height = `${g.h}px`;
  }

  private track(e: PointerEvent, target: HTMLElement, cursor: string, step: (dx: number, dy: number) => Geo): void {
    if (e.button !== 0 || isMobile(viewport()) || !this.geo) return;
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    target.setPointerCapture(e.pointerId);
    document.body.classList.add('arrastando');
    document.body.style.cursor = cursor;
    const move = (ev: PointerEvent) => this.apply(step(ev.clientX - x0, ev.clientY - y0), false);
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      document.body.classList.remove('arrastando');
      document.body.style.removeProperty('cursor');
      if (this.geo) saveGeo(storage(), this.geo);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  private startDrag(e: PointerEvent, bar: HTMLElement): void {
    // botões da barra (Fechar, Centralizar) não começam arrasto
    if ((e.target as Element).closest('button, a, input, select, textarea')) return;
    const start = this.geo!;
    this.track(e, bar, 'grabbing', (dx, dy) => moveGeo(start, dx, dy, viewport()));
  }

  private startResize(e: PointerEvent, dir: ResizeDir, handle: HTMLElement): void {
    const start = this.geo!;
    const cursor = dir === 'direita' ? 'ew-resize' : dir === 'baixo' ? 'ns-resize' : 'nwse-resize';
    this.track(e, handle, cursor, (dx, dy) => resizeGeo(start, dir, dx, dy, viewport()));
  }
}
