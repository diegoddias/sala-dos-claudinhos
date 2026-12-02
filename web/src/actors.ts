// Os claudinhos e os agentes secretos: para onde vão, o que fazem e como aparecem.

import type { ActivityKind, SessionInfo, SubagentInfo } from '../../shared/types.ts';
import { sobABarra, type Desk, type Layout, type Pt, type Spot } from './room.ts';
import { claudinho, miniAgent, type Facing, type Pose, type Squash } from './sprites.ts';
import { Hat, hasHat } from './hat.ts';
import { quemFala } from './rotina.ts';
import { CALM_TEMPER, DustPool, LIFT_TIME, MINI_FALL, clampDrop, dropLift, dropSquash, dropTotal, fallTime, holdLift, isAngry, temperDrop, type Temper } from './drag.ts';

const SPEED = 40; // px do mundo por segundo
const MINI_SPEED = 60;
/** quem foi solto longe do chefe volta correndo */
const MINI_HURRY = 2.6;

/** `roda`: fim do expediente, conversando no sofá/cafeteira; `porta`: dúvida esquecida, acenando na porta. */
export type Mode = 'entrando' | 'mesa' | 'agentes' | 'duvida' | 'espera' | 'livre' | 'saindo' | 'roda' | 'porta';

/** Lugar de alguém na roda do fim do expediente (ou na porta): onde fica, como e a vez dele de falar. */
export interface Lugar extends Pt {
  pose: Pose;
  facing: Facing;
  ordem: number;
}

/** Atividade de descanso, escolhida ao acaso quando a sessão está parada. */
type Idle =
  | { kind: 'andar' }
  | { kind: 'pular'; hops: number }
  | { kind: 'spot'; spot: Spot; pose: Pose; seconds: number }
  | { kind: 'alongar'; seconds: number }
  | { kind: 'papo'; partner: string; seconds: number }
  | { kind: 'dormir'; spot: Spot | null };

/**
 * Recado do menu do botão direito (café, sofá, mesa): só enfeite e temporário. Enquanto dura, o estado da
 * sessão espera; quando acaba, ele volta ao que a sessão pede.
 */
export interface Errand {
  kind: 'cafe' | 'sofa' | 'mesa';
  spot: Spot | null;
  pose: Pose;
  facing: Facing;
  /** quanto fica lá depois de chegar */
  seconds: number;
}
/** Quanto dura cada recado depois de chegar. */
export const ERRAND_SECONDS = { cafe: 5, sofa: 20, mesa: 20 } as const;
/** Carinho: cara feliz por este tempo. */
export const PET_SECONDS = 2;
/** Chacoalhado: o "!" fica este tempo; acordado, não volta a dormir por {@link AWAKE_SECONDS}. */
export const SHAKE_SECONDS = 1.4;
export const AWAKE_SECONDS = 90;
/** Bolada de papel: cara de susto por este tempo. */
export const SUSTO_SECONDS = 0.9;

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  kind: 'codigo' | 'fumaca' | 'z' | 'nota' | 'vapor' | 'bolha' | 'coracao' | 'xicara' | 'confete' | 'brilho' | 'fumacaEscura' | 'texto';
  glyph?: string;
  /** cor do confete */
  cor?: string;
}

let seed = 12345;
export function rand(): number {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 4294967296;
}
function pick<T>(list: T[]): T {
  return list[Math.floor(rand() * list.length)];
}

export class Avatar {
  id: string;
  info: SessionInfo;
  costume: string;
  label: string;
  x: number;
  y: number;
  path: Pt[] = [];
  facing: Facing = 0;
  pose: Pose = 'stand';
  mode: Mode = 'entrando';
  idle: Idle | null = null;
  idleTimer = 0;
  t = rand() * 10;
  blinkT = 2 + rand() * 3;
  blinking = false;
  desk: Desk | null = null;
  spot: Spot | null = null;
  arrived = false;
  gone = false;
  /** nome do arquivo que aparece por alguns segundos quando começa a editar */
  flash: { text: string; until: number } | null = null;
  lastDetail = '';
  /** tempo desde o começo do pulinho (-1 = no chão) */
  hopT = -1;
  /** no colo de alguém (arrastado com o ponteiro) */
  held = false;
  /** segundos no colo */
  heldT = 0;
  /** segundos desde que foi solto (-1 = não está caindo) e a altura de onde caiu */
  dropT = -1;
  dropFrom = 0;
  /** quantas vezes foi solto há pouco e até quando está bravo (relógio: `t` em ms) */
  temper: Temper = CALM_TEMPER;
  /** o chapéu (fantasia da cabeça): tirado, caído, sendo buscado */
  hat = new Hat();
  /** recado do menu (café, sofá, mesa) */
  errand: Errand | null = null;
  /** cara feliz até este instante (relógio `t`, em s) */
  happyUntil = 0;
  /** abaixado pegando algo do chão até este instante (relógio `t`) */
  abaixadoAte = -1;
  /** "!" de chacoalhado até este instante */
  exclaimUntil = 0;
  /** acordado: não volta a dormir antes disto */
  awakeUntil = 0;
  /** cara de susto (bolada de papel) até este instante */
  sustoUntil = 0;
  /** selinho parado sobre a cabeça (movimento reduzido: no lugar do confete, do brilho e da fumaça), até `ate` (ms) */
  selo: { tipo: 'festa' | 'erro'; ate: number } | null = null;
  /** de madrugada e de folga: gorro de dormir no lugar da fantasia (só enfeite) */
  pijama = false;
  /** o lugar (roda ou porta) para onde já foi mandado, "x,y" */
  alvo = '';

  constructor(info: SessionInfo, at: Pt) {
    this.id = info.id;
    this.info = info;
    this.costume = info.costume;
    this.label = info.title;
    this.x = at.x;
    this.y = at.y;
  }

  get activity(): ActivityKind | null {
    return this.info.activity?.kind ?? null;
  }

  update(info: SessionInfo, costume: string, label: string, now: number): void {
    this.info = info;
    this.costume = costume;
    this.label = label;
    // trocou para uma fantasia sem chapéu no meio da busca: não há o que buscar
    if (!hasHat(costume) && this.hat.busy && this.hat.phase !== 'mao') this.hat.reset();
    const a = info.activity;
    const detail = a?.kind === 'editando' ? a.detail ?? '' : '';
    if (detail && detail !== this.lastDetail) {
      const name = detail.split(/[\\/]/).pop() ?? detail;
      this.flash = { text: name, until: now + 4500 };
    }
    this.lastDetail = detail;
  }

  /** Modo que o estado da sessão pede agora (e a sala: fim do expediente, aceno na porta). */
  wantedMode(world?: World): Mode {
    if (this.mode === 'saindo') return 'saindo';
    const s = this.info.state;
    if (s === 'DUVIDA') return world?.acenam.has(this.id) ? 'porta' : 'duvida';
    if (s === 'TRABALHANDO') return this.activity === 'agentes' ? 'agentes' : 'mesa';
    if (this.activity === 'esperando') return 'espera';
    return world?.roda?.has(this.id) ? 'roda' : 'livre';
  }

  /** Pulinho com achatar e esticar: prepara, sobe esticado, pousa achatado. */
  hop(world: World): void {
    if (world.calm || this.hopT >= 0 || this.seated || this.held || this.dropT >= 0) return;
    this.hopT = 0;
  }

  /** Pulinho de comemoração: pula até sentado na cadeira (nunca no movimento reduzido). */
  pulinho(world: World): void {
    if (world.calm || this.hopT >= 0 || this.held || this.dropT >= 0) return;
    this.hopT = 0;
  }

  get squash(): Squash {
    if (this.held) return 0;
    if (this.dropT >= 0) return dropSquash(this.dropT, this.dropFrom);
    // abaixado pegando o chapéu do chão
    if (this.hat.phase === 'pegando' || this.t < this.abaixadoAte) return 1;
    return hopShape(this.hopT).squash;
  }

  /** altura do pulo (ou do colo), em pixels do mundo */
  get lift(): number {
    if (this.held) return holdLift(this.heldT);
    if (this.dropT >= 0) return dropLift(this.dropT, this.dropFrom);
    return hopShape(this.hopT).lift;
  }

  /** caindo ou pousando depois de solto */
  get dropping(): boolean {
    return this.dropT >= 0;
  }

  /** Levanta no colo: larga o que fazia (lugar, caminho, descanso) e fica pendurado. */
  pickUp(world: World): void {
    world.release(this);
    this.path = [];
    this.idle = null;
    this.hopT = -1;
    this.dropT = -1;
    this.held = true;
    // movimento reduzido: já aparece no alto, sem subir
    this.heldT = world.calm ? LIFT_TIME : 0;
    this.facing = 0;
    this.errand = null;
    // ia buscar o chapéu: fica para depois de pousar
    this.hat.interrupt();
    if (this.mode !== 'saindo') this.mode = 'livre';
  }

  /** Enquanto no colo: os pés acompanham o ponteiro, sem sair da sala. */
  holdAt(world: World, x: number, y: number): void {
    const l = world.layout;
    const nx = Math.min(Math.max(x, 6), l.W - 6);
    const ny = Math.min(Math.max(y, l.wallH + 4), l.H - 4);
    if (Math.abs(nx - this.x) > 0.5) this.facing = nx > this.x ? 1 : -1;
    this.x = nx;
    this.y = ny;
  }

  /** Solta: vai para o chão livre mais perto do ponto e cai da altura em que estava. */
  drop(world: World, x: number, y: number): void {
    if (!this.held) return;
    this.temper = temperDrop(this.temper, this.t * 1000);
    const at = clampDrop(world.layout, x, y);
    this.x = at.x;
    this.y = at.y;
    this.dropFrom = this.lift;
    this.held = false;
    this.facing = 0;
    if (world.calm || fallTime(this.dropFrom) === 0) {
      // movimento reduzido: só põe no chão
      this.dropT = -1;
      world.landed(this);
      this.afterDrop(world);
      return;
    }
    this.dropT = 0;
  }

  /** De volta ao chão: retoma o que o estado pede (a mesa, se trabalha; passear, se está de folga). */
  private afterDrop(world: World): void {
    if (this.mode === 'saindo') {
      this.go(world, world.layout.door);
      return;
    }
    this.mode = 'livre';
    this.idle = null;
    this.idleTimer = 0.6 + rand();
  }

  go(world: World, to: Pt): void {
    this.path = world.layout.grid.path({ x: this.x, y: this.y }, to);
    this.arrived = false;
  }

  /** bravo de tanto ser arrastado (só enfeite) */
  get angry(): boolean {
    return isAngry(this.temper, this.t * 1000);
  }

  /** A fantasia que aparece agora: sem o chapéu enquanto ele está fora da cabeça. */
  get shownCostume(): string {
    if (this.pijama) return 'pijama';
    return hasHat(this.costume) && !this.hat.onHead ? 'nenhuma' : this.costume;
  }

  /** Tem chapéu na cabeça agora (dá para tirar). De pijama, o gorro de dormir não sai. */
  get wearingHat(): boolean {
    return !this.pijama && hasHat(this.costume) && this.hat.phase === 'cabeca';
  }

  get happy(): boolean {
    return this.t < this.happyUntil || this.hat.phase === 'feliz';
  }

  get exclaiming(): boolean {
    return this.t < this.exclaimUntil;
  }

  /** Dormindo, ou de folga no sofá (o que "Acordar" levanta). */
  get sleepy(): boolean {
    if (this.errand) return this.errand.kind === 'sofa';
    return this.mode === 'livre' && (this.idle?.kind === 'dormir' || (this.idle?.kind === 'spot' && this.idle.spot.kind === 'sofa'));
  }

  /** No sofá (pelo descanso, pelo recado ou esperando). */
  get onSofa(): boolean {
    if (this.errand) return this.errand.kind === 'sofa';
    return this.spot?.kind === 'sofa' || (this.idle?.kind === 'dormir' && this.idle.spot?.kind === 'sofa');
  }

  /** Na mesa (trabalhando ou mandado para lá). */
  get atDesk(): boolean {
    if (this.errand) return this.errand.kind === 'mesa';
    return this.mode === 'mesa' || this.mode === 'agentes' || this.mode === 'duvida';
  }

  /** O lugar dele agora na roda do fim do expediente ou na porta. */
  lugar(world: World): Lugar | null {
    if (this.mode === 'roda') return world.roda?.get(this.id) ?? null;
    if (this.mode === 'porta') return world.portaDe(this.id);
    return null;
  }

  /** Ocupado demais para o menu mandar andar (no colo, caindo, atrás do chapéu, saindo). */
  get busy(): boolean {
    return this.held || this.dropT >= 0 || this.hat.busy || this.mode === 'saindo';
  }

  /**
   * Tira o chapéu e joga no chão perto (pelo menu): sai da cabeça (`abaY`, a última linha do chapéu na cabeça),
   * cai ao lado e ele vai buscar. Devolve false sem chapéu ou ocupado.
   */
  tossHat(world: World, abaY: number): boolean {
    if (!this.wearingHat || this.held || this.dropT >= 0 || this.mode === 'saindo') return false;
    const side = this.x > world.layout.W / 2 ? -1 : 1;
    const at = clampDrop(world.layout, this.x + side * 18, this.y + 6);
    this.hat.take(this.x, abaY);
    const ev = this.hat.drop(this.x, abaY, at.x, at.y, world.calm);
    if (ev === 'pousou') world.hatLanded(this);
    return true;
  }

  /** Devolveram o chapéu em cima dele: volta direto para a cabeça e ele fica feliz (como no carinho). */
  hatReturned(world: World): void {
    this.hat.reset();
    this.pet(world);
  }

  /** Carinho: cara feliz, coraçõezinhos (nenhum no movimento reduzido) e, se estava bravo, acalma. */
  pet(world: World): void {
    this.temper = CALM_TEMPER;
    this.happyUntil = this.t + PET_SECONDS;
    if (world.calm) return;
    for (let i = 0; i < 3; i++) {
      world.emit({ x: this.x - 6 + i * 4 + rand() * 2, y: this.y - 22 - this.lift + i * 3, vx: rand() * 6 - 3, vy: -12 - rand() * 4, life: 0, max: 1.1 + i * 0.15, kind: 'coracao' });
    }
    this.hop(world);
  }

  /** Levou uma bolada de papel: cara de susto por um instante (e um pulinho, fora do movimento reduzido). */
  susto(world: World): void {
    this.sustoUntil = this.t + SUSTO_SECONDS;
    this.hop(world);
  }

  /**
   * Corre atrás da bolinha de papel: só quem está de folga, solto e à toa (passeando, parado, alongando ou
   * pulando; nunca dormindo, no sofá, na roda, na porta ou num recado). Devolve false quando não vai.
   */
  perseguir(world: World, to: Pt): boolean {
    if (this.busy || this.errand || this.mode !== 'livre' || this.seated) return false;
    if (this.idle && this.idle.kind !== 'andar' && this.idle.kind !== 'alongar' && this.idle.kind !== 'pular') return false;
    world.release(this);
    this.idle = { kind: 'andar' };
    this.idleTimer = 0.5;
    this.go(world, to);
    return true;
  }

  /** Pode ser mandado fazer uma tarefa da sala (guardar a bolinha, juntar papel, carinho no gato). */
  get disponivel(): boolean {
    return !this.busy && !this.errand && this.mode === 'livre' && !this.seated;
  }

  /**
   * Tarefa da sala (guardar a bolinha, juntar a folha, ir até o gato): qualquer um de folga e solto vai, até
   * quem estava dormindo ou no sofá (levanta). Nunca quem trabalha, está num recado, na roda ou na porta.
   */
  irFazer(world: World, to: Pt): boolean {
    if (!this.disponivel) return false;
    if (this.idle && this.idle.kind !== 'andar' && this.idle.kind !== 'alongar' && this.idle.kind !== 'pular') {
      this.path = [];
      this.finishIdle(world);
    }
    world.release(this);
    this.idle = { kind: 'andar' };
    this.idleTimer = 1;
    this.go(world, to);
    return true;
  }

  /** Fica parado onde está por `s` segundos (no meio de uma tarefa), olhando para `olhar` se dado. */
  parar(s: number, olhar?: Pt): void {
    if (!this.disponivel) return;
    this.path = [];
    this.idle = { kind: 'andar' };
    this.idleTimer = Math.max(this.idleTimer, s);
    if (olhar && Math.abs(olhar.x - this.x) > 1) this.facing = olhar.x > this.x ? 1 : -1;
  }

  /** Abaixa (pegando algo do chão) por `s` segundos. */
  abaixar(s: number): void {
    this.abaixadoAte = this.t + s;
  }

  /** Chacoalhar: pulinho e "!"; dormindo ou de folga no sofá, levanta e fica acordado um tempo. */
  shake(world: World): void {
    this.exclaimUntil = this.t + SHAKE_SECONDS;
    this.awakeUntil = this.t + AWAKE_SECONDS;
    if (this.errand?.kind === 'sofa') this.endErrand(world);
    else if (this.mode === 'livre' && (this.idle?.kind === 'dormir' || (this.idle?.kind === 'spot' && this.idle.spot.kind === 'sofa'))) {
      this.path = [];
      this.finishIdle(world);
    }
    if (!this.path.length && !this.seated) this.pose = 'stand';
    this.hop(world);
  }

  /** Café sem cafeteira na sala: uma xicrinha com coração sobe da cabeça e ele fica feliz. */
  coffeeHere(world: World): void {
    this.happyUntil = this.t + PET_SECONDS;
    if (!world.calm) world.emit({ x: this.x - 4, y: this.y - 26 - this.lift, vx: 0, vy: -8, life: 0, max: 1.6, kind: 'xicara' });
  }

  /**
   * Manda fazer um recado (café, sofá, mesa). Devolve false quando não dá: ocupado, sem cafeteira, sem sofá
   * livre ou sem mesa.
   */
  sendTo(world: World, kind: Errand['kind']): boolean {
    if (this.busy) return false;
    if (kind === 'mesa' && !this.desk) return false;
    world.release(this);
    const spot = kind === 'mesa' ? null : world.claim(this, kind);
    if (kind !== 'mesa' && !spot) return false;
    const to: Pt = spot ?? this.desk!.seat;
    this.idle = null;
    this.spot = spot;
    this.mode = kind === 'mesa' ? 'mesa' : 'livre';
    this.errand = { kind, spot, pose: kind === 'cafe' ? 'mug' : 'sit', facing: spot?.facing ?? 0, seconds: ERRAND_SECONDS[kind] };
    this.go(world, to);
    return true;
  }

  private endErrand(world: World): void {
    world.release(this);
    this.errand = null;
    this.idle = null;
    this.mode = 'livre';
    this.idleTimer = 0.5 + rand();
  }

  /** Anda um passo do caminho. Devolve true se andou (ainda tinha caminho). */
  private walk(dt: number, world: World): boolean {
    if (!this.path.length) return false;
    const target = this.path[0];
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const d = Math.hypot(dx, dy);
    const sp = SPEED * (this.mode === 'duvida' || this.mode === 'porta' || this.hat.phase === 'buscando' ? 1.4 : 1);
    if (d <= sp * dt) {
      this.x = target.x;
      this.y = target.y;
      this.path.shift();
      if (!this.path.length) this.onArrive(world);
    } else {
      this.x += (dx / d) * sp * dt;
      this.y += (dy / d) * sp * dt;
      this.facing = Math.abs(dx) > 0.5 ? (dx > 0 ? 1 : -1) : 0;
    }
    this.pose = WALK[Math.floor(this.t * 9) % 4];
    return true;
  }

  /** Chapéu fora da cabeça: susto parado, depois vai até ele, abaixa, pega e põe de volta. */
  private stepHat(dt: number, world: World): void {
    const h = this.hat;
    if (h.ready) {
      // se estava na mesa, levanta: busca e depois volta (a sessão manda de novo quando terminar)
      world.release(this);
      this.idle = null;
      this.errand = null;
      if (this.mode !== 'entrando') this.mode = 'livre';
      h.fetch();
      this.go(world, { x: h.x, y: h.y });
      if (!this.path.length) h.arrive();
    }
    if (h.phase === 'buscando') {
      if (!this.walk(dt, world) && h.phase === 'buscando') h.arrive();
      return;
    }
    // surpreso (parado onde estava; sentado continua sentado), abaixado pegando ou no pulinho feliz
    this.path = [];
    if (this.seated) {
      if (this.pose !== 'sit' && this.pose !== 'read') this.pose = 'sit';
    } else this.pose = 'stand';
  }

  step(dt: number, world: World): void {
    this.t += dt;
    // o chapéu cai, é pego e volta para a cabeça
    const hev = this.hat.step(dt, world.calm);
    if (hev === 'pousou') world.hatLanded(this);
    if (hev === 'colocou') {
      this.happyUntil = this.t + 0.8;
      this.hop(world);
    }
    if (this.mode === 'saindo') {
      // vai embora: o chapéu volta para a cabeça (o que está no ponteiro fica com main.ts até soltar)
      if (this.hat.busy && this.hat.phase !== 'mao') this.hat.reset();
      this.errand = null;
    }
    // bravo: fumacinha saindo da cabeça (nenhuma no movimento reduzido)
    if (!world.calm && this.angry && rand() < dt * 4) {
      const side = rand() < 0.5 ? -1 : 1;
      world.emit({ x: this.x + side * (3 + rand() * 3), y: this.y - 24 - this.lift, vx: side * (2 + rand() * 3), vy: -12 - rand() * 6, life: 0, max: 0.7, kind: 'fumaca' });
    }
    if (this.held) {
      this.heldT += dt;
      this.blinkT -= dt;
      if (this.blinkT <= 0) {
        this.blinking = !this.blinking;
        this.blinkT = this.blinking ? 0.12 : 1 + rand() * 2;
      }
      this.pose = world.calm ? 'dangle0' : Math.floor(this.t * 8) % 2 ? 'dangle1' : 'dangle0';
      return;
    }
    if (this.dropT >= 0) {
      const before = this.dropT;
      this.dropT += dt;
      const T = fallTime(this.dropFrom);
      if (before < T && this.dropT >= T) world.landed(this);
      this.pose = this.dropT < T ? 'dangle0' : 'stand';
      if (this.dropT >= dropTotal(this.dropFrom)) {
        this.dropT = -1;
        this.afterDrop(world);
      }
      return;
    }
    if (this.hopT >= 0) {
      this.hopT += dt;
      if (this.hopT > HOP_TIME) this.hopT = -1;
    }
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blinking = !this.blinking;
      this.blinkT = this.blinking ? 0.14 : 2 + rand() * 4;
    }

    // atrás do chapéu: a sessão espera até ele pôr de volta
    if (this.hat.busy && this.mode !== 'saindo') {
      this.stepHat(dt, world);
      return;
    }
    // recado do menu: idem, até terminar
    if (this.errand) {
      if (this.walk(dt, world)) return;
      this.actErrand(dt, world);
      return;
    }

    const wanted = this.wantedMode(world);
    if (this.mode === 'entrando') {
      if (this.path.length === 0) this.mode = 'livre';
    } else if (wanted !== this.mode) {
      this.enter(wanted, world);
    }

    // anda
    if (this.walk(dt, world)) return;

    this.act(dt, world);
    // bravo e parado de pé: bate o pé (um par de pernas sobe e desce)
    if (this.angry && !world.calm && this.pose === 'stand') this.pose = Math.floor(this.t * 5) % 2 ? 'walk0' : 'stand';
  }

  private actErrand(dt: number, world: World): void {
    const e = this.errand!;
    this.pose = e.pose;
    this.facing = e.facing;
    e.seconds -= dt;
    if (e.kind === 'cafe' && !world.calm && rand() < dt) world.emit({ x: this.x + 8, y: this.y - 14, vx: 0, vy: -6, life: 0, max: 1, kind: 'vapor' });
    if (e.seconds <= 0) this.endErrand(world);
  }

  private enter(mode: Mode, world: World): void {
    world.release(this);
    this.alvo = '';
    this.mode = mode;
    this.idle = null;
    this.idleTimer = 0;
    const desk = this.desk;
    switch (mode) {
      case 'mesa':
        if (desk) this.go(world, desk.seat);
        break;
      case 'agentes':
      case 'duvida':
        if (desk) this.go(world, desk.front);
        break;
      case 'espera': {
        const seat = world.claim(this, 'sofa');
        if (seat) {
          this.spot = seat;
          this.go(world, seat);
        } else if (desk) this.go(world, desk.seat);
        break;
      }
      case 'livre':
        this.idleTimer = 0.5 + rand() * 2;
        break;
      case 'saindo':
        this.go(world, world.layout.door);
        break;
      case 'roda':
      case 'porta': {
        const l = this.lugar(world);
        if (l) {
          this.alvo = `${l.x},${l.y}`;
          this.go(world, l);
        }
        break;
      }
      default:
        break;
    }
  }

  private onArrive(world: World): void {
    this.arrived = true;
    this.facing = 0;
    if (this.hat.phase === 'buscando') this.hat.arrive();
    if (this.mode === 'saindo') {
      this.gone = true;
      world.puff(this.x, this.y - 8);
    }
    if (this.mode === 'livre' && this.idle?.kind === 'andar') this.idleTimer = 1 + rand() * 3;
    if (this.mode === 'duvida') this.hop(world);
  }

  private act(dt: number, world: World): void {
    const blinkPose = (p: Pose): Pose => p;
    switch (this.mode) {
      case 'mesa': {
        const k = this.activity;
        const typing = Math.floor(this.t * 7) % 2 ? 'type0' : 'type1';
        this.pose = k === 'lendo' ? 'read' : k === 'pensando' ? 'sit' : typing;
        this.facing = 0;
        if (k !== 'lendo' && k !== 'pensando' && rand() < dt * 2.2 && this.desk) {
          world.emit({ x: this.desk.cx + (rand() * 10 - 5), y: this.desk.top + 12, vx: rand() * 8 - 4, vy: -10 - rand() * 6, life: 0, max: 1.4, kind: 'codigo', glyph: pick(['{', '}', ';', '<', '>', '/', '=', '(', ')']) });
        }
        if (k === 'testes' && rand() < dt * 2 && this.desk) {
          world.emit({ x: this.x + 6, y: this.y - 22, vx: rand() * 4 - 2, vy: -8, life: 0, max: 1, kind: 'bolha' });
        }
        break;
      }
      case 'agentes':
        this.pose = 'whistle';
        this.facing = Math.floor(this.t) % 4 === 0 ? 1 : 0;
        if (rand() < dt * 1.6) world.emit({ x: this.x + 5, y: this.y - 18, vx: 6 + rand() * 4, vy: -10, life: 0, max: 1.4, kind: 'nota' });
        break;
      case 'duvida':
        this.pose = Math.floor(this.t * 3) % 2 ? 'wave0' : 'wave1';
        this.facing = 0;
        // pulinhos de quem quer atenção, de vez em quando
        if (rand() < dt * 0.45) this.hop(world);
        break;
      case 'espera':
        this.pose = Math.floor(this.t / 3) % 3 === 0 ? 'mug' : 'sit';
        if (this.spot?.kind !== 'sofa') this.pose = Math.floor(this.t / 3) % 3 === 0 ? 'mug' : 'sit';
        if (rand() < dt * 0.8) world.emit({ x: this.x + 8, y: this.y - 14, vx: rand() * 2 - 1, vy: -6, life: 0, max: 1.2, kind: 'vapor' });
        break;
      case 'livre':
        this.actIdle(dt, world, blinkPose);
        break;
      case 'roda': {
        // fim do expediente: no lugar da roda, de frente para o meio; quem fala gesticula
        const l = this.lugar(world);
        if (l && this.alvo !== `${l.x},${l.y}`) {
          this.alvo = `${l.x},${l.y}`;
          this.go(world, l);
          if (this.path.length) break;
        }
        this.facing = l?.facing ?? 0;
        const pose = l?.pose ?? 'stand';
        const n = world.roda?.size ?? 0;
        const fala = !world.calm && !!l && quemFala(Date.now() / 1000, n) === l.ordem;
        this.pose = fala && pose === 'stand' ? (Math.floor(this.t * 3) % 2 ? 'talk' : 'stand') : pose;
        if (pose === 'mug' && !world.calm && rand() < dt * 0.6) world.emit({ x: this.x + 8, y: this.y - 14, vx: 0, vy: -6, life: 0, max: 1, kind: 'vapor' });
        break;
      }
      case 'porta': {
        // dúvida esquecida: na porta, acenando para quem passa
        const l = this.lugar(world);
        if (l && this.alvo !== `${l.x},${l.y}`) {
          this.alvo = `${l.x},${l.y}`;
          this.go(world, l);
          if (this.path.length) break;
        }
        this.facing = 0;
        this.pose = world.calm ? 'wave0' : Math.floor(this.t * 4) % 2 ? 'wave0' : 'wave1';
        if (rand() < dt * 0.3) this.hop(world);
        break;
      }
      default:
        this.pose = 'stand';
    }
  }

  private actIdle(dt: number, world: World, _bp: (p: Pose) => Pose): void {
    const idle = this.idle;
    if (idle?.kind === 'spot') {
      this.pose = idle.pose;
      this.facing = idle.spot.facing;
      idle.seconds -= dt;
      if (idle.spot.kind === 'cafe' && rand() < dt) world.emit({ x: this.x + 8, y: this.y - 14, vx: 0, vy: -6, life: 0, max: 1, kind: 'vapor' });
      if (idle.seconds <= 0) this.finishIdle(world);
      return;
    }
    if (idle?.kind === 'pular') {
      this.pose = 'stand';
      if (this.hopT < 0) {
        if (idle.hops <= 0) this.finishIdle(world);
        else {
          idle.hops--;
          this.hop(world);
          if (world.calm) idle.hops = 0;
        }
      }
      return;
    }
    if (idle?.kind === 'alongar') {
      this.pose = Math.floor(this.t * 1.5) % 2 ? 'stretch' : 'stand';
      idle.seconds -= dt;
      if (idle.seconds <= 0) this.finishIdle(world);
      return;
    }
    if (idle?.kind === 'papo') {
      const partner = world.avatars.get(idle.partner);
      if (!partner || partner.mode !== 'livre' || partner.idle?.kind !== 'papo') {
        this.finishIdle(world);
        return;
      }
      if (partner.path.length) {
        this.pose = 'stand';
        return;
      }
      this.facing = partner.x > this.x ? 1 : -1;
      this.pose = Math.floor(this.t * 2 + (this.id.charCodeAt(0) % 2)) % 2 ? 'talk' : 'stand';
      idle.seconds -= dt;
      if (idle.seconds <= 0) this.finishIdle(world);
      return;
    }
    if (idle?.kind === 'dormir') {
      this.pose = 'sleep';
      if (rand() < dt * 0.7) world.emit({ x: this.x + 4, y: this.y - 18, vx: 3, vy: -5, life: 0, max: 2.2, kind: 'z' });
      // dorme até o estado mudar
      return;
    }
    this.pose = 'stand';
    this.idleTimer -= dt;
    if (this.idleTimer <= 0) this.chooseIdle(world);
  }

  private finishIdle(world: World): void {
    world.release(this);
    this.idle = null;
    this.idleTimer = 1 + rand() * 3;
  }

  private chooseIdle(world: World): void {
    const quietFor = Date.now() - this.info.lastActivity;
    // chacoalhado há pouco: fica acordado
    if (quietFor > 2 * 3600_000 && this.t >= this.awakeUntil) {
      const seat = world.claim(this, 'sofa');
      this.idle = { kind: 'dormir', spot: seat };
      if (seat) {
        this.spot = seat;
        this.go(world, seat);
      } else if (this.desk) this.go(world, this.desk.seat);
      return;
    }
    const roll = rand();
    if (roll < 0.14) {
      const partner = world.findChatPartner(this);
      if (partner) {
        const meet = world.freePoint(this);
        const other = { x: meet.x + 14, y: meet.y };
        const seconds = 4 + rand() * 4;
        this.idle = { kind: 'papo', partner: partner.id, seconds };
        partner.idle = { kind: 'papo', partner: this.id, seconds };
        world.release(partner);
        this.go(world, meet);
        partner.go(world, other);
        return;
      }
    }
    if (roll < 0.21) {
      this.idle = { kind: 'alongar', seconds: 2 + rand() * 2 };
      return;
    }
    if (roll < 0.27) {
      this.idle = { kind: 'pular', hops: 1 + Math.floor(rand() * 3) };
      return;
    }
    if (roll < 0.38) {
      this.idle = { kind: 'andar' };
      this.go(world, world.freePoint(this));
      return;
    }
    const kinds: Spot['kind'][] = ['cafe', 'agua', 'planta', 'janela', 'quadro', 'estante', 'sofa'];
    // na copa do retrato: o sofá e a poltrona chamam mais, e a impressora entra na roda
    if (world.layout.orientation === 'retrato') kinds.push('sofa');
    if (world.layout.spots.some((s) => s.kind === 'impressora')) kinds.push('impressora');
    const kind = pick(kinds);
    const spot = world.claim(this, kind);
    if (!spot) {
      this.idle = { kind: 'andar' };
      this.go(world, world.freePoint(this));
      return;
    }
    const poses: Record<string, Pose> = { cafe: 'mug', agua: 'mug', planta: 'water', janela: 'back', quadro: 'back', estante: 'back', sofa: 'sit', impressora: 'back' };
    const seconds = kind === 'sofa' ? 6 + rand() * 8 : 3 + rand() * 4;
    this.idle = { kind: 'spot', spot, pose: poses[kind] ?? 'stand', seconds };
    this.spot = spot;
    this.go(world, spot);
  }

  /** `calm` (movimento reduzido): sem o fôlego alternando de quem está ofegante. */
  sprite(calm = false): HTMLCanvasElement {
    const angry = this.angry;
    const surprised = !angry && (this.held || (this.dropT >= 0 && this.dropT < fallTime(this.dropFrom)) || this.hat.surprised || this.t < this.sustoUntil);
    const happy = !angry && !surprised && this.happy;
    return claudinho({
      pose: this.pose, facing: this.facing, blink: this.blinking && !happy, costume: this.shownCostume, tick: Math.floor(this.t * 2), squash: this.squash, surprised, angry, happy,
    });
  }

  /** Livre e parado no meio da sala: pode ser empurrado de leve para não grudar em outro. */
  get loose(): boolean {
    if (this.held || this.dropT >= 0 || this.path.length || this.mode !== 'livre' || this.errand || this.hat.busy) return false;
    return !this.idle || this.idle.kind === 'andar' || this.idle.kind === 'alongar' || this.idle.kind === 'pular';
  }

  /** Sentado atrás da mesa: a mesa cobre a parte de baixo. */
  get seated(): boolean {
    if (this.held || this.dropT >= 0) return false;
    return !this.path.length && (this.mode === 'mesa' || (this.mode === 'espera' && this.spot?.kind !== 'sofa'));
  }
}

/**
 * Ponto da roda em volta do chefe onde o agente `index` de `count` quer estar. É também para onde corre quem
 * foi solto longe: o ponto acompanha o chefe, então se o chefe foi levado para outro canto, vai para lá.
 */
export function orbitPoint(parent: Pt, angle: number, index: number, count: number, wobble = 0): Pt {
  const base = (index / Math.max(1, count)) * Math.PI * 2;
  const r = 15 + (count > 4 ? 5 : 0) + wobble;
  return { x: parent.x + Math.cos(angle + base) * r, y: parent.y + 4 + Math.sin(angle + base) * r * 0.45 };
}

export class MiniAgent {
  key: string;
  parentId: string;
  sub: SubagentInfo;
  x: number;
  y: number;
  angle: number;
  t = rand();
  dying = false;
  dead = false;
  /** segundos desde que acabou: dá um pulinho e some numa nuvem */
  dyingT = 0;
  facing: Facing = 0;
  /** o chefe está no colo de alguém (ou caindo dele) */
  flustered = false;
  /** no colo de alguém (arrastado com o ponteiro) */
  held = false;
  /** segundos no colo */
  heldT = 0;
  /** segundos desde que foi solto (-1 = não está caindo) e a altura de onde caiu */
  dropT = -1;
  dropFrom = 0;
  /** pousou longe e está voltando correndo para a roda em volta do chefe */
  homing = false;
  /** quantas vezes foi solto há pouco e até quando está bravo (relógio: `t` em ms) */
  temper: Temper = CALM_TEMPER;
  /** pulinho de chacoalhado (-1 = no chão) */
  hopT = -1;
  /** "!" de chacoalhado até este instante (relógio `t`, em s) */
  exclaimUntil = 0;
  /** de visita a um ponto da sala (incomodando o gato); null: rodeia o chefe */
  visita: Pt | null = null;

  constructor(parent: Avatar, sub: SubagentInfo, index: number) {
    this.key = `${parent.id}:${sub.toolUseId}`;
    this.parentId = parent.id;
    this.sub = sub;
    this.angle = index * 1.3 + rand();
    this.x = parent.x;
    this.y = parent.y + 2;
  }

  /** caindo ou pousando depois de solto */
  get dropping(): boolean {
    return this.dropT >= 0;
  }

  /** Carinho: acalma e solta coraçõezinhos (nenhum no movimento reduzido). */
  pet(world: World): void {
    if (this.dying) return;
    this.temper = CALM_TEMPER;
    if (world.calm) return;
    for (let i = 0; i < 2; i++) {
      world.emit({ x: this.x - 4 + i * 4, y: this.y - 14 - this.lift + i * 2, vx: rand() * 4 - 2, vy: -10 - rand() * 3, life: 0, max: 0.9 + i * 0.15, kind: 'coracao' });
    }
  }

  /** Chacoalhar: pulinho (nenhum no movimento reduzido) e um "!". */
  shake(world: World): void {
    if (this.dying) return;
    this.exclaimUntil = this.t + SHAKE_SECONDS;
    if (!world.calm && !this.held && this.dropT < 0) this.hopT = 0;
  }

  get exclaiming(): boolean {
    return !this.dying && this.t < this.exclaimUntil;
  }

  /** Levanta no colo: para de rodear o chefe e fica pendurado, aflito. */
  pickUp(world: World): void {
    if (this.dying) return;
    this.hopT = -1;
    this.held = true;
    // movimento reduzido: já aparece no alto, sem subir
    this.heldT = world.calm ? LIFT_TIME : 0;
    this.dropT = -1;
    this.homing = false;
    this.flustered = false;
    this.facing = 0;
  }

  /** Enquanto no colo: os pés acompanham o ponteiro, sem sair da sala. */
  holdAt(world: World, x: number, y: number): void {
    const l = world.layout;
    const nx = Math.min(Math.max(x, 6), l.W - 6);
    const ny = Math.min(Math.max(y, l.wallH + 4), l.H - 4);
    if (Math.abs(nx - this.x) > 0.5) this.facing = nx > this.x ? 1 : -1;
    this.x = nx;
    this.y = ny;
  }

  /** Solta: chão livre mais perto do ponto (nunca embaixo da barra), cai devagar e depois volta ao chefe. */
  drop(world: World, x: number, y: number): void {
    if (!this.held) return;
    this.temper = temperDrop(this.temper, this.t * 1000);
    const at = clampDrop(world.layout, x, y);
    this.x = at.x;
    this.y = at.y;
    this.dropFrom = this.lift;
    this.held = false;
    this.facing = 0;
    if (world.calm || fallTime(this.dropFrom, MINI_FALL) === 0) {
      // movimento reduzido: só põe no chão
      this.dropT = -1;
      world.landed(this);
      this.homing = true;
      return;
    }
    this.dropT = 0;
  }

  step(dt: number, world: World, index: number, count: number): void {
    this.t += dt;
    const parent = world.avatars.get(this.parentId);
    if (!parent) {
      this.dying = true;
    }
    if (this.dying) {
      // acabou no meio do colo ou da queda: some de onde está
      this.held = false;
      this.dropT = -1;
      this.dyingT += dt;
      if (this.dyingT > 0.3 || world.calm) {
        this.dead = true;
        world.puff(this.x, this.y - 6);
      }
      return;
    }
    if (this.held) {
      this.heldT += dt;
      return;
    }
    if (this.hopT >= 0) {
      this.hopT += dt;
      if (this.hopT > HOP_TIME) this.hopT = -1;
    }
    if (this.dropT >= 0) {
      const before = this.dropT;
      this.dropT += dt;
      const T = fallTime(this.dropFrom, MINI_FALL);
      if (before < T && this.dropT >= T) world.landed(this);
      if (this.dropT >= dropTotal(this.dropFrom, MINI_FALL)) {
        this.dropT = -1;
        this.homing = true;
      }
      return;
    }
    // o chefe foi levantado: correm em volta dele, aflitos, aos pulinhos
    this.flustered = !world.calm && (parent!.held || parent!.dropping);
    this.angle += dt * (this.flustered ? 4.5 : 0.9);
    const wobble = this.flustered ? Math.sin(this.t * 17 + index) * 3 : 0;
    // de visita a algum lugar da sala (incomodando o gato): vai até lá em vez de rodear o chefe
    const to = this.visita ?? orbitPoint(parent!, this.angle, index, count, wobble);
    const dx = to.x - this.x;
    const dy = to.y - this.y;
    const d = Math.hypot(dx, dy);
    if (this.homing && d < 2) this.homing = false;
    const hurry = this.homing ? MINI_HURRY : (d > 30 ? 2 : 1) * (this.flustered ? 2.5 : 1);
    const sp = Math.min(d, MINI_SPEED * dt * hurry);
    if (d > 0.01) {
      this.x += (dx / d) * sp;
      this.y += (dy / d) * sp;
      if (this.flustered) this.facing = Math.floor(this.t * 6 + index) % 2 ? 1 : -1;
      else this.facing = Math.abs(dx) > 0.3 ? (dx > 0 ? 1 : -1) : 0;
    }
  }

  /** altura do pulinho de despedida, do colo ou da queda */
  get lift(): number {
    if (this.dying) return Math.round(Math.sin(Math.min(1, this.dyingT / 0.3) * Math.PI) * 4);
    if (this.held) return holdLift(this.heldT, MINI_FALL);
    if (this.dropT >= 0) return dropLift(this.dropT, this.dropFrom, MINI_FALL);
    if (this.hopT >= 0) return Math.round(hopShape(this.hopT).lift * 0.6);
    return this.flustered ? Math.round(Math.abs(Math.sin(this.t * 16)) * 3) : 0;
  }

  get squash(): Squash {
    if (this.dying) return this.dyingT < 0.06 ? 1 : -1;
    if (this.held) return 0;
    if (this.dropT >= 0) return dropSquash(this.dropT, this.dropFrom, MINI_FALL);
    if (this.hopT >= 0) return hopShape(this.hopT).squash;
    return 0;
  }

  /** bravo de tanto ser arrastado (só enfeite) */
  get angry(): boolean {
    return !this.dying && isAngry(this.temper, this.t * 1000);
  }

  /** no colo ou ainda no ar depois de solto */
  get aflito(): boolean {
    return this.held || (this.dropT >= 0 && this.dropT < fallTime(this.dropFrom, MINI_FALL));
  }

  /** `calm` (movimento reduzido): no colo fica parado, sem balançar. */
  sprite(calm = false): HTMLCanvasElement {
    // no colo e no ar: pernas balançando, óculos tortos, suor e walkie abanando
    const aflito = this.aflito;
    const frame = aflito ? (calm ? 0 : Math.floor(this.t * 8)) : Math.floor(this.t * 10);
    return miniAgent(frame, this.facing, this.squash, aflito, this.angry);
  }
}

/** Estado compartilhado do mundo: quem está onde e quais lugares estão ocupados. */
export class World {
  layout: Layout;
  avatars = new Map<string, Avatar>();
  minis = new Map<string, MiniAgent>();
  particles: Particle[] = [];
  /** prefers-reduced-motion: sem pulinhos */
  calm = false;
  /** fim do expediente: o lugar de cada um na roda (null: expediente normal); veja {@link montarRoda} */
  roda: Map<string, Lugar> | null = null;
  /** quem foi para a porta acenar (dúvida esquecida), na ordem em que chegaram */
  acenam = new Set<string>();
  /** poeirinha de quem é solto no chão (vetor fixo, com teto) */
  dust = new DustPool(40);
  /** chamado quando um claudinho ou agente solto toca o chão (o som fica com main.ts) */
  onLand: ((a: Avatar | MiniAgent) => void) | null = null;
  private claims = new Map<Spot, string>();
  private deskOf = new Map<string, number>();

  constructor(layout: Layout) {
    this.layout = layout;
  }

  setLayout(layout: Layout): void {
    this.layout = layout;
    this.claims.clear();
    for (const a of this.avatars.values()) {
      const idx = this.deskOf.get(a.id);
      a.desk = idx !== undefined && idx < layout.desks.length ? layout.desks[idx] : null;
      if (!a.desk) this.assignDesk(a);
      // reposiciona com o novo tamanho e recomeça o que estava fazendo
      a.x = Math.min(Math.max(a.x, 6), layout.W - 6);
      a.y = Math.min(Math.max(a.y, layout.wallH + 4), layout.H - 4);
      a.path = [];
      a.idle = null;
      a.spot = null;
      a.errand = null;
      // chapéu no chão de uma sala que mudou de tamanho: volta para a cabeça (o do ponteiro fica)
      if (a.hat.busy && a.hat.phase !== 'mao') a.hat.reset();
      if (a.mode !== 'saindo' && a.mode !== 'entrando') a.mode = 'livre';
      // a sala mudou no meio da queda: termina a queda já no chão novo
      if (a.dropT >= 0) {
        const at = clampDrop(layout, a.x, a.y);
        a.x = at.x;
        a.y = at.y;
      }
    }
    for (const m of this.minis.values()) {
      if (m.dropT >= 0) {
        const at = clampDrop(layout, m.x, m.y);
        m.x = at.x;
        m.y = at.y;
      } else if (m.held) m.holdAt(this, m.x, m.y);
    }
  }

  /**
   * A barra de controles abriu (a sala é a mesma, só o chão embaixo dela ficou bloqueado): quem está
   * parado embaixo dela sai para o chão livre mais perto; quem ia para lá muda o destino; quem só passa
   * por baixo refaz o caminho. Ninguém perde o que estava fazendo.
   */
  saiDeBaixoDaBarra(): void {
    const l = this.layout;
    for (const a of this.avatars.values()) {
      if (a.mode === 'saindo' || a.held || a.dropping || a.seated) continue;
      const fim = a.path.length ? a.path[a.path.length - 1] : null;
      if (fim) a.go(this, sobABarra(l, fim) ? clampDrop(l, fim.x, fim.y) : fim);
      else if (sobABarra(l, a)) a.go(this, clampDrop(l, a.x, a.y));
    }
  }

  /**
   * Monta a roda do fim do expediente com estes claudinhos: primeiro os lugares do sofá (sentados), depois
   * a cafeteira e o galão (de caneca) e, faltando, de pé em volta do primeiro lugar, virados para ele.
   */
  montarRoda(ids: string[]): Map<string, Lugar> {
    const l = this.layout;
    const sentar = l.spots.filter((s) => s.kind === 'sofa');
    const caneca = l.spots.filter((s) => s.kind === 'cafe' || s.kind === 'agua');
    const out = new Map<string, Lugar>();
    const base: Pt = sentar[0] ?? caneca[0] ?? { x: l.W / 2, y: l.H / 2 };
    const usados: Pt[] = [];
    const livre = (p: Pt) => {
      if (p.x < 6 || p.x > l.W - 6 || p.y < l.wallH + 6 || p.y > l.H - 4) return false;
      if (!l.grid.free(Math.floor(p.x / 4), Math.floor(p.y / 4))) return false;
      if (l.controls && p.x >= l.controls.x && p.x <= l.controls.x + l.controls.w && p.y >= l.controls.y) return false;
      return usados.every((u) => Math.hypot(u.x - p.x, (u.y - p.y) * 1.6) >= 14);
    };
    const roda: Array<Omit<Lugar, 'ordem'>> = [
      ...sentar.map((s) => ({ x: s.x, y: s.y, pose: 'sit' as Pose, facing: s.facing })),
      ...caneca.map((s) => ({ x: s.x, y: s.y, pose: 'mug' as Pose, facing: s.facing })),
    ];
    for (const r of roda) usados.push(r);
    // em pé: anéis em volta do primeiro lugar
    for (let ring = 1; roda.length < ids.length && ring <= 5; ring++) {
      for (let k = 0; k < 8 && roda.length < ids.length; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const p = { x: Math.round(base.x + Math.cos(ang) * 18 * ring), y: Math.round(base.y + 10 + Math.sin(ang) * 9 * ring) };
        if (!livre(p)) continue;
        usados.push(p);
        roda.push({ ...p, pose: 'stand', facing: p.x > base.x + 2 ? -1 : p.x < base.x - 2 ? 1 : 0 });
      }
    }
    ids.forEach((id, i) => {
      const r = roda[i] ?? { ...this.freePoint(null), pose: 'stand' as Pose, facing: 0 as Facing };
      out.set(id, { ...r, ordem: i });
    });
    return out;
  }

  /** Liga (com a lista de quem participa) ou desliga o fim do expediente. Só remonta quando a turma muda. */
  setRoda(ids: string[] | null): void {
    if (!ids || !ids.length) {
      this.roda = null;
      return;
    }
    const mesmo = this.roda && this.roda.size === ids.length && ids.every((id) => this.roda!.has(id));
    if (!mesmo) this.roda = this.montarRoda(ids);
  }

  /** Onde fica na porta quem acena (um ao lado do outro, à esquerda da porta). */
  portaDe(id: string): Lugar | null {
    const i = [...this.acenam].indexOf(id);
    if (i < 0) return null;
    const d = this.layout.door;
    return { x: Math.max(8, d.x - 2 - i * 14), y: d.y + 10, pose: 'wave0', facing: 0, ordem: i };
  }

  assignDesk(a: Avatar): void {
    const used = new Set(this.deskOf.values());
    const prev = this.deskOf.get(a.id);
    if (prev !== undefined && prev < this.layout.desks.length) {
      a.desk = this.layout.desks[prev];
      return;
    }
    const free = this.layout.desks.find((d) => !used.has(d.index));
    if (free) {
      this.deskOf.set(a.id, free.index);
      a.desk = free;
    }
  }

  freeDesk(id: string): void {
    this.deskOf.delete(id);
  }

  claim(a: Avatar, kind: Spot['kind']): Spot | null {
    const options = this.layout.spots.filter((s) => s.kind === kind && !this.claims.has(s));
    if (!options.length) return null;
    const s = pick(options);
    this.claims.set(s, a.id);
    return s;
  }

  release(a: Avatar): void {
    for (const [s, id] of this.claims) if (id === a.id) this.claims.delete(s);
    a.spot = null;
  }

  findChatPartner(a: Avatar): Avatar | null {
    const others = [...this.avatars.values()].filter(
      (o) => o !== a && o.mode === 'livre' && !o.path.length && (!o.idle || o.idle.kind === 'andar'),
    );
    return others.length ? pick(others) : null;
  }

  /**
   * Um ponto livre do chão, o mais longe possível de quem já está por ali.
   * No retrato, quem está de folga prefere a copa (lá embaixo, perto do sofá e do café).
   */
  freePoint(self: Avatar | null): Pt {
    let best: Pt | null = null;
    let bestD = -1;
    const lounge = this.layout.lounge;
    const inLounge = !!lounge && rand() < 0.7;
    for (let i = 0; i < 10; i++) {
      const p = (inLounge && lounge && this.layout.grid.randomFreeIn(rand, lounge)) || this.layout.grid.randomFree(rand, this.layout.wallH + 10);
      let d = Infinity;
      for (const o of this.avatars.values()) {
        if (o === self) continue;
        const end = o.path.length ? o.path[o.path.length - 1] : o;
        d = Math.min(d, Math.hypot(end.x - p.x, (end.y - p.y) * 1.6));
      }
      if (d > bestD) {
        bestD = d;
        best = p;
      }
      if (d > 40) break;
    }
    return best ?? this.layout.grid.randomFree(rand, this.layout.wallH + 10);
  }

  /** Empurra de leve quem está solto e grudado em outro claudinho, para a sala não virar um bolo. */
  separate(dt: number): void {
    const list = [...this.avatars.values()].filter((a) => a.loose);
    const all = [...this.avatars.values()].filter((a) => a.mode !== 'saindo' && !a.seated);
    const MIN = 24;
    const g = this.layout.grid;
    for (const a of list) {
      for (const b of all) {
        if (a === b) continue;
        let dx = a.x - b.x;
        const d = Math.hypot(dx, (a.y - b.y) * 1.6);
        if (d >= MIN) continue;
        if (Math.abs(dx) < 0.01) dx = a.id < b.id ? -1 : 1;
        const nx = a.x + Math.sign(dx) * Math.min(MIN - d, 24 * dt);
        if (g.free(Math.floor(nx / 4), Math.floor(a.y / 4))) a.x = nx;
      }
    }
  }

  /** Um claudinho (ou agente secreto) solto tocou o chão: poeirinha nos pés (nenhuma no movimento reduzido). */
  landed(a: Avatar | MiniAgent): void {
    const small = a instanceof MiniAgent;
    if (!this.calm) this.dust.burst(a.x, a.y, small ? 5 : 8, rand, small);
    this.onLand?.(a);
  }

  /** O chapéu de alguém tocou o chão: poeirinha pequena (nenhuma no movimento reduzido). */
  hatLanded(a: Avatar): void {
    if (!this.calm) this.dust.burst(a.hat.x, a.hat.y, 5, rand, true);
  }

  emit(p: Particle): void {
    if (this.particles.length < 400) this.particles.push(p);
  }

  puff(x: number, y: number): void {
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2;
      this.emit({ x, y, vx: Math.cos(ang) * 16, vy: Math.sin(ang) * 10 - 4, life: 0, max: 0.6 + rand() * 0.3, kind: 'fumaca' });
    }
  }

  stepParticles(dt: number): void {
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'confete') {
        p.vy += 70 * dt;
        p.vx *= 0.97;
      }
      if (p.kind === 'texto') p.vy *= 0.94;
      if (p.kind === 'fumaca' || p.kind === 'fumacaEscura') {
        p.vx *= 0.9;
        p.vy *= 0.9;
      }
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    this.dust.step(dt);
  }
}

const WALK: Pose[] = ['walk0', 'walk1', 'walk2', 'walk3'];
const HOP_TIME = 0.5;

/** Forma do pulo no tempo: achata (prepara), estica no ar, achata ao pousar. */
export function hopShape(t: number): { squash: Squash; lift: number } {
  if (t < 0 || t > HOP_TIME) return { squash: 0, lift: 0 };
  if (t < 0.08) return { squash: 1, lift: 0 };
  if (t < 0.38) {
    const k = (t - 0.08) / 0.3;
    return { squash: -1, lift: Math.round(Math.sin(k * Math.PI) * 6) };
  }
  if (t < 0.46) return { squash: 1, lift: 0 };
  return { squash: 0, lift: 0 };
}
