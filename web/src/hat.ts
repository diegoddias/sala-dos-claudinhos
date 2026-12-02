// Tirar o chapéu do claudinho e jogar no chão: ele vai buscar e põe de volta. Só enfeite: nada disto muda a
// sessão nem o ajuste salvo da fantasia. Aqui fica a parte pura (onde fica o chapéu no desenho, quem o ponteiro
// pega e as fases do chapéu); o desenho fica em sprites.ts e main.ts, o andar até ele em actors.ts.

/**
 * Onde o chapéu é desenhado, em px do mundo, em volta do claudinho de pé: `left`/`right` a partir do meio
 * (o x dos pés), `up`/`down` a partir da linha de cima da cabeça (o `headTop` de main.ts; `down` é a última
 * linha desenhada, contada para baixo). `grab` é até onde vai a área de pegar para baixo: nunca entra no
 * corpo, para não brigar com pegar o claudinho no colo.
 */
export interface HatBox {
  left: number;
  right: number;
  up: number;
  down: number;
  grab: number;
}

/** As fantasias que ficam na cabeça (as outras são roupa ou coisa na mão: não saem). */
export const HAT_BOX: Readonly<Record<string, HatBox>> = {
  capacete: { left: -9, right: 8, up: 4, down: 0, grab: 0 },
  gorro: { left: -8, right: 7, up: 6, down: 1, grab: 0 },
  'chapeu-festa': { left: -5, right: 4, up: 11, down: -1, grab: -1 },
  cartola: { left: -7, right: 6, up: 8, down: 0, grab: 0 },
  boina: { left: -8, right: 5, up: 4, down: 0, grab: 0 },
  bone: { left: -7, right: 9, up: 4, down: 0, grab: 0 },
  coroa: { left: -5, right: 4, up: 6, down: -1, grab: -1 },
  headset: { left: -9, right: 8, up: 2, down: 7, grab: -1 },
  antena: { left: -2, right: 2, up: 8, down: -1, grab: -1 },
};

/** Folga em volta do chapéu para pegar (px do mundo): chapéu é alvo pequeno. */
export const HAT_PAD = 1;

export function hasHat(costume: string): boolean {
  return Object.hasOwn(HAT_BOX, costume);
}

export interface HatHit {
  id: string;
  /** x dos pés do dono */
  x: number;
  /** linha de cima da cabeça do dono (já com pulo e assento) */
  top: number;
  costume: string;
}

/** Está em cima do chapéu na cabeça (px do mundo)? */
export function onHat(h: HatHit, x: number, y: number, pad = HAT_PAD): boolean {
  const b = HAT_BOX[h.costume];
  if (!b) return false;
  return x >= h.x + b.left - pad && x <= h.x + b.right + pad && y >= h.top - b.up - pad && y <= h.top + b.grab;
}

/** De quem é o chapéu debaixo do ponteiro; empate: o claudinho mais na frente (cabeça mais embaixo). */
export function pickHat(x: number, y: number, hats: readonly HatHit[]): string | null {
  let best: HatHit | null = null;
  for (const h of hats) if (onHat(h, x, y) && (!best || h.top > best.top)) best = h;
  return best?.id ?? null;
}

/** Chapéu caído no chão: `x`,`y` é o meio da aba no chão. */
export function onFloorHat(costume: string, hx: number, hy: number, x: number, y: number, pad = HAT_PAD + 1): boolean {
  const b = HAT_BOX[costume];
  if (!b) return false;
  const h = b.up + b.down + 1;
  return x >= hx + b.left - pad && x <= hx + b.right + pad && y >= hy - h - pad && y <= hy + pad;
}

// ---------------------------------------------------------------------------
// Fases do chapéu

/**
 * - `cabeca`: no lugar;
 * - `mao`: no ponteiro (ou jogado pelo menu, antes de cair);
 * - `caindo`: a caminho do chão;
 * - `chao`: caído; o dono ainda está surpreso;
 * - `buscando`: o dono anda até ele;
 * - `pegando`: o dono se abaixa e pega;
 * - `feliz`: de volta na cabeça, pulinho feliz.
 */
export type HatPhase = 'cabeca' | 'mao' | 'caindo' | 'chao' | 'buscando' | 'pegando' | 'feliz';

/** Quanto tempo o chapéu leva para cair (do colo até o chão). */
export const HAT_FALL = 0.28;
/** Altura do chapéu no ponteiro, acima de onde vai cair. */
export const HAT_LIFT = 10;
/** Susto antes de ir buscar. */
export const HAT_SURPRISE = 0.6;
/** Abaixado pegando. */
export const HAT_PICK = 0.35;
/** Pulinho feliz depois de pôr de volta. */
export const HAT_HAPPY = 0.7;

/** Evento que o passo devolve: pousou (poeirinha), pôs na cabeça (pulinho), terminou. */
export type HatEvent = 'pousou' | 'colocou' | 'pronto' | null;

export class Hat {
  phase: HatPhase = 'cabeca';
  /** onde está (ou vai cair): o meio da aba, no chão, em px do mundo */
  x = 0;
  y = 0;
  /** de onde caiu: o meio da aba desenhado no instante de soltar */
  fromX = 0;
  fromY = 0;
  /** segundos na fase */
  t = 0;

  /** No lugar (inclui o pulinho feliz depois de pôr). */
  get onHead(): boolean {
    return this.phase === 'cabeca' || this.phase === 'feliz';
  }

  /** O dono está ocupado com o chapéu (não segue o que a sessão pede até terminar). */
  get busy(): boolean {
    return this.phase !== 'cabeca';
  }

  /** Cara de surpresa: chapéu tirado e ainda não foi buscar. */
  get surprised(): boolean {
    return this.phase === 'mao' || this.phase === 'caindo' || this.phase === 'chao';
  }

  /** No chão, à espera (dá para pegar de novo com o ponteiro). */
  get onFloor(): boolean {
    return this.phase === 'chao' || this.phase === 'buscando';
  }

  private set(p: HatPhase): void {
    this.phase = p;
    this.t = 0;
  }

  /** Tira (da cabeça ou do chão). Devolve false se não dá agora (caindo, sendo pego). */
  take(x: number, y: number): boolean {
    if (this.phase !== 'cabeca' && this.phase !== 'feliz' && !this.onFloor) return false;
    this.set('mao');
    this.x = x;
    this.y = y;
    return true;
  }

  /** No ponteiro: o ponto do chão debaixo dele (o desenho fica {@link HAT_LIFT} acima). */
  hold(x: number, y: number): void {
    if (this.phase !== 'mao') return;
    this.x = x;
    this.y = y;
  }

  /**
   * Solta: cai de (`fromX`,`fromY`), o meio da aba desenhado agora, até (`x`,`y`) no chão. `calm` (movimento
   * reduzido): já aparece no chão. Devolve 'pousou' quando já está no chão.
   */
  drop(fromX: number, fromY: number, x: number, y: number, calm: boolean): HatEvent {
    if (this.phase !== 'mao') return null;
    this.x = x;
    this.y = y;
    this.fromX = fromX;
    this.fromY = fromY;
    if (calm) {
      this.set('chao');
      return 'pousou';
    }
    this.set('caindo');
    return null;
  }

  /** Onde o meio da aba é desenhado agora (px do mundo). */
  drawAt(): { x: number; y: number } {
    if (this.phase === 'mao') return { x: this.x, y: this.y - HAT_LIFT };
    if (this.phase === 'caindo') {
      const k = Math.min(1, this.t / HAT_FALL);
      // anda reto para o lado e cai com gravidade
      return { x: this.fromX + (this.x - this.fromX) * k, y: this.fromY + (this.y - this.fromY) * k * k };
    }
    return { x: this.x, y: this.y };
  }

  /** O dono foi buscar (só do chão, depois do susto). */
  fetch(): boolean {
    if (!this.ready) return false;
    this.set('buscando');
    return true;
  }

  /** O dono chegou nele: abaixa e pega. */
  arrive(): void {
    if (this.onFloor) this.set('pegando');
  }

  /** O dono foi pego no colo, ou a busca foi interrompida: o chapéu fica no chão, e ele vai de novo depois. */
  interrupt(): void {
    if (this.phase === 'buscando' || this.phase === 'pegando') {
      this.phase = 'chao';
      this.t = HAT_SURPRISE;
    } else if (this.phase === 'feliz') this.set('cabeca');
  }

  /** Volta para a cabeça na hora (o dono saiu da sala, a sala mudou de tamanho). */
  reset(): void {
    this.set('cabeca');
  }

  /** Pode ir buscar agora? (caído e o susto já passou) */
  get ready(): boolean {
    return this.phase === 'chao' && this.t >= HAT_SURPRISE;
  }

  step(dt: number, calm: boolean): HatEvent {
    this.t += dt;
    switch (this.phase) {
      case 'caindo':
        if (this.t >= HAT_FALL) {
          this.set('chao');
          return 'pousou';
        }
        return null;
      case 'pegando':
        if (calm || this.t >= HAT_PICK) {
          this.set('feliz');
          return 'colocou';
        }
        return null;
      case 'feliz':
        if (calm || this.t >= HAT_HAPPY) {
          this.set('cabeca');
          return 'pronto';
        }
        return null;
      default:
        return null;
    }
  }
}

/** Folga em volta do dono para contar "soltou em cima dele" (px do mundo). */
export const DEVOLVER_PAD = 3;

/**
 * Soltou o chapéu em cima do próprio dono? (`x`,`y`: o meio da aba desenhado no instante de soltar, px do
 * mundo.) Vale o corpo ou a cabeça do dono, com uma folguinha; se outro claudinho estiver na frente (pés mais
 * embaixo) no mesmo ponto, não é o dono, e o chapéu cai no chão como sempre.
 */
export function soltouSobreODono(x: number, y: number, donoId: string, avatars: readonly { id: string; x: number; y: number; top: number }[], pad = DEVOLVER_PAD): boolean {
  let frente: { id: string; y: number } | null = null;
  for (const a of avatars) {
    if (Math.abs(x - a.x) <= 10 + pad && y >= a.top - pad && y <= a.y + 2 + pad && (!frente || a.y > frente.y)) frente = a;
  }
  return frente?.id === donoId;
}
