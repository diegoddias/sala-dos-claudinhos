// As brincadeiras da sala juntas: o gato, a bolinha de papel (e a lixeira), os papéis que o gato derruba, a
// plantinha e o mural na parede, as cenas raras com o gato e o "juntar a folha". main.ts chama o passo, o
// desenho e a entrada; as regras ficam nos módulos de cada uma (gato.ts, bola.ts, cesta.ts, cenas.ts,
// planta.ts, mural.ts). Um claudinho por tarefa, e só quem está de folga. Só enfeite: nada aqui mexe em sessão ou ponte (a
// entrega de bilhete passa pelo painel do mural, com o envio do crachá).

import type { Avatar, World } from './actors.ts';
import { rand } from './actors.ts';
import type { Layout, Pt } from './room.ts';
import { deFolga } from './rotina.ts';
import { Gato, desenharGato, lugarNoSofa, noGato, type ArredoresDoGato, type OpcoesDoGato } from './gato.ts';
import {
  assentar, chaoDoLayout, chute, colisaoComClaudinhos, desenharBola, desenharLixeira, lixeiraDe, naBola, naLixeira, passoDaBola,
  velocidade, velocidadeDoArremesso, PARADA_S, type ChaoDaBola, type EstadoBola,
} from './bola.ts';
import { desenharPlanta, type Estagio } from './planta.ts';
import { bilheteEm, desenharMural, lugarDoMural, noMural, type BilheteSala, type LugarDoMural } from './mural.ts';
import { retangulo } from './pixel.ts';
import {
  Cansaco, alvoNaLixeira, escolherGuardador, frenteDaLixeira, novaGuarda, novoVoo, passoDaGuarda, pontoDoVoo, vooAcabou,
  type Candidato, type Guarda, type Voo,
} from './cesta.ts';
import { P } from './palette.ts';
import {
  ABAIXAR_S, CENA_CHECA_S, PATADA_S, RAIO_CARINHO, escolherQuem, esperaDaFolha, novaCena, novoJuntar, passoDaCena, passoDoJuntar, pertoDoGato,
  pontoRodeando, sortearCena, JUNTAR_DE_NOVO_S, type Cena, type Juntar, type TipoCena,
} from './cenas.ts';

export type AlvoBrincadeira = { kind: 'gato' } | { kind: 'bola' } | { kind: 'lixeira' } | { kind: 'mural'; bilhete: BilheteSala | null } | { kind: 'planta' };

interface Papel {
  x: number;
  y: number;
  de: Pt;
  para: Pt;
  t: number;
  /** a mesa de onde caiu (a folha volta para a pilhinha dela) */
  mesa: number;
  /** segundos até alguém vir juntar */
  espera: number;
  /** nas mãos de quem está juntando, a esta altura */
  alto: number;
}
const PAPEL_QUEDA = 0.5;
const MAX_PAPEIS = 6;

interface Bola extends EstadoBola {
  segura: boolean;
  amostras: Array<{ x: number; y: number; t: number }>;
  /** voando para dentro da lixeira (ninguém pega nem chuta) */
  voo: Voo | null;
  /** nas mãos de quem está guardando */
  carregada: boolean;
}

/** Resultado de "mandar alguém guardar": quem foi (id), ou null se ninguém estava de folga (foi jogada). */
export type Guardou = { quem: string | null } | null;

export class Brincadeiras {
  world: World;
  gato: Gato;
  bola: Bola | null = null;
  papeis: Papel[] = [];
  mural: LugarDoMural | null = null;
  bilhetes: BilheteSala[] = [];
  estagio: Estagio = 0;
  murcha = false;
  /** quem está indo atrás da bolinha (id do claudinho ou 'gato') */
  perseguidor: string | null = null;
  private olharBola = 0;
  /** quem está guardando a bolinha (ninguém chuta enquanto isso) */
  guarda: Guarda | null = null;
  readonly cansaco = new Cansaco();
  private relogio = 0;
  private repetir = 0;
  /** quem está juntando uma folha (uma de cada vez) e qual */
  juntar: Juntar | null = null;
  private folha: Papel | null = null;
  private repetirJ = 0;
  /** a cena rara com o gato em andamento, quando acabou a última e o próximo sorteio */
  cena: Cena | null = null;
  private cenaFim = -Infinity;
  private sorteio = CENA_CHECA_S;
  /** vitrine/demo: força esta cena (repete a cada 15 s), ignorando o sorteio */
  forcarCena: TipoCena | null = null;
  private chao: ChaoDaBola;
  /** pilhinha de papel de cada claudinho (main.ts) */
  baguncaDe: (id: string) => number = () => 0;
  /** um som de quique (main.ts liga ao som da sala) */
  onQuique: ((forte: boolean) => void) | null = null;

  constructor(world: World) {
    this.world = world;
    const l = world.layout;
    this.gato = new Gato(this.pontoInicial(l));
    this.chao = chaoDoLayout(l);
    this.mural = lugarDoMural(l);
    if (world.calm) this.gato.aquietar(l);
  }

  private pontoInicial(l: Layout): Pt {
    return lugarNoSofa(l) ?? l.grid.randomFree(rand, l.wallH + 10);
  }

  setLayout(l: Layout): void {
    this.chao = chaoDoLayout(l);
    this.mural = lugarDoMural(l);
    this.gato.setLayout(l, this.world.calm);
    this.encerrarJuntar(false);
    this.encerrarCena();
    this.papeis = [];
    if (this.bola?.voo) this.bola = null;
    this.guarda = null;
    if (this.bola) {
      this.bola.carregada = false;
      assentar(this.bola, this.chao);
      this.bola.z = 0;
      this.bola.vx = this.bola.vy = this.bola.vz = 0;
    }
  }

  // -------------------------------------------------------------------------
  // passo

  private mesaDoDono(i: number): Avatar | undefined {
    for (const a of this.world.avatars.values()) if (a.desk?.index === i) return a;
    return undefined;
  }

  private arredores(): ArredoresDoGato {
    const w = this.world;
    const l = w.layout;
    return {
      layout: l,
      calm: w.calm,
      rand,
      mesaLivre: (i) => !this.mesaDoDono(i)?.seated,
      opcoes: (): OpcoesDoGato => {
        const folga: number[] = [];
        const papel: number[] = [];
        for (const a of w.avatars.values()) {
          if (!a.desk || a.seated || a.mode === 'saindo' || !deFolga(a.info)) continue;
          folga.push(a.desk.index);
          if (this.baguncaDe(a.id) - this.folhasCaidas(a.desk.index) > 0) papel.push(a.desk.index);
        }
        return { mesasDeFolga: folga, mesasComPapel: papel, sofa: lugarNoSofa(l), janela: !!l.window, pontoLivre: () => l.grid.randomFree(rand, l.wallH + 10) };
      },
      derrubou: (i, de, para) => this.folhaCaiu(i, de, para),
    };
  }

  /** O gato derrubou uma folha da pilhinha da mesa `mesa`: cai de `de` em `para` e espera alguém juntar. */
  folhaCaiu(mesa: number, de: Pt, para: Pt): void {
    if (this.papeis.length >= MAX_PAPEIS) {
      // a mais velha volta sozinha para a mesa (nunca a que está sendo juntada)
      const k = this.papeis.findIndex((p) => p !== this.folha);
      if (k >= 0) this.papeis.splice(k, 1);
    }
    const t = this.world.calm ? PAPEL_QUEDA : 0;
    this.papeis.push({ x: de.x, y: de.y, de, para, t, mesa, espera: esperaDaFolha(rand), alto: 0 });
  }

  step(dt: number): 'pousou' | null {
    this.relogio += dt;
    const ev = this.gato.step(dt, this.arredores());
    for (const p of this.papeis) {
      p.t += dt;
      if (p.alto > 0) continue;
      const k = Math.min(1, p.t / PAPEL_QUEDA);
      p.x = p.de.x + (p.para.x - p.de.x) * k;
      p.y = p.de.y + (p.para.y - p.de.y) * k * k;
    }
    this.passoDaBola(dt);
    this.passoDasFolhas(dt);
    this.passoDasCenas(dt);
    return ev;
  }

  /** Quem está numa tarefa agora (guardar, juntar, carinho, atrás da bolinha): não pega outra. */
  private ocupados(): Set<string> {
    const o = new Set<string>();
    if (this.guarda) o.add(this.guarda.quem);
    if (this.juntar) o.add(this.juntar.quem);
    if (this.cena?.tipo === 'carinho') o.add(this.cena.quem);
    if (this.perseguidor && this.perseguidor !== 'gato') o.add(this.perseguidor);
    return o;
  }

  /** Folhas caídas de cada mesa (a pilhinha desenhada fica menor enquanto elas estão no chão). */
  folhasCaidas(mesa: number): number {
    let n = 0;
    for (const p of this.papeis) if (p.mesa === mesa) n++;
    return n;
  }

  // -------------------------------------------------------------------------
  // juntar a folha que o gato derrubou

  private passoDasFolhas(dt: number): void {
    const w = this.world;
    for (const p of this.papeis) if (p.t >= PAPEL_QUEDA && p !== this.folha) p.espera -= dt;
    if (w.calm) {
      // movimento reduzido: depois do tempo, a folha só volta para a mesa
      this.papeis = this.papeis.filter((p) => p.espera > 0);
      return;
    }
    if (this.juntar && this.folha) {
      this.passoDoJuntar(this.juntar, this.folha, dt);
      return;
    }
    const p = this.papeis.find((x) => x.espera <= 0);
    if (!p) return;
    const quem = escolherQuem(this.candidatos(), p, this.ocupados());
    if (quem && w.avatars.get(quem)?.irFazer(w, { x: p.x, y: p.y })) {
      this.juntar = novoJuntar(quem);
      this.folha = p;
      this.repetirJ = 0.6;
    } else p.espera = JUNTAR_DE_NOVO_S; // ninguém de folga: espera alguém ficar
  }

  private passoDoJuntar(j: Juntar, p: Papel, dt: number): void {
    const w = this.world;
    const a = w.avatars.get(j.quem);
    const d = w.layout.desks[p.mesa];
    const mesa = d ? d.front : p.para;
    const r = passoDoJuntar(j, dt, a?.disponivel ? a : null, { x: p.x, y: p.y }, mesa);
    if (r === 'desistiu') {
      this.encerrarJuntar(true);
      return;
    }
    if (r === 'entregou') {
      // de volta na pilhinha da mesa
      this.papeis = this.papeis.filter((x) => x !== p);
      this.juntar = null;
      this.folha = null;
      a!.hop(w);
      return;
    }
    if (r === 'abaixou') {
      a!.parar(ABAIXAR_S + 0.4, p);
      a!.abaixar(ABAIXAR_S);
    }
    if (r === 'pegou') {
      a!.irFazer(w, mesa);
      this.repetirJ = 0.6;
    }
    if (j.fase === 'levando') {
      // nas mãos, na frente dele
      p.x = a!.x + 4;
      p.y = a!.y + 0.2;
      p.alto = 11;
    }
    this.repetirJ -= dt;
    if (this.repetirJ <= 0 && j.fase !== 'abaixando') {
      this.repetirJ = 0.6;
      a!.irFazer(w, j.fase === 'indo' ? { x: p.x, y: p.y } : mesa);
    }
  }

  /** Para de juntar; `soltar`: a folha cai onde está e espera de novo. */
  private encerrarJuntar(soltar: boolean): void {
    const p = this.folha;
    if (p && soltar) {
      p.alto = 0;
      p.de = { x: p.x, y: p.y };
      p.para = { x: p.x, y: p.y };
      p.espera = JUNTAR_DE_NOVO_S * 3;
    }
    this.juntar = null;
    this.folha = null;
  }

  // -------------------------------------------------------------------------
  // cenas raras com o gato

  /** Quem pode fazer carinho agora: claudinho de folga perto do gato, sem outra tarefa. */
  private quemFazCarinho(): string | null {
    // forçada na demonstração: qualquer um de folga, perto ou não
    return escolherQuem(this.candidatos(), this.gato, this.ocupados(), this.forcarCena ? Infinity : RAIO_CARINHO);
  }

  /** Um mini agente que pode ir incomodar o gato (não está no colo, caindo nem acabando). */
  private agenteLivre(): string | null {
    for (const m of this.world.minis.values()) if (!m.dying && !m.held && m.dropT < 0) return m.key;
    return null;
  }

  private passoDasCenas(dt: number): void {
    const w = this.world;
    const g = this.gato;
    if (this.cena) {
      this.passoDaCena(this.cena, dt);
      return;
    }
    this.sorteio -= dt;
    if (this.sorteio > 0) return;
    this.sorteio = this.forcarCena ? 1 : CENA_CHECA_S;
    // a bolinha na sala, o gato no colo, num poleiro ou atrás dela: nada de cena (movimento reduzido: o gato
    // fica parado no sofá, e a cena é só o estado final)
    if (this.bola || !(w.calm ? !g.noColo && g.fase !== 'caindo' : g.noChao)) return;
    const carinho = this.quemFazCarinho();
    const agente = this.agenteLivre();
    let tipo: TipoCena | null;
    if (this.forcarCena) tipo = this.relogio - this.cenaFim >= 15 ? this.forcarCena : null;
    else tipo = sortearCena(this.relogio, this.cenaFim, { carinho: !!carinho, agente: !!agente }, rand);
    if (tipo === 'carinho' && carinho) this.comecarCena('carinho', carinho);
    else if (tipo === 'agente' && agente) this.comecarCena('agente', agente);
  }

  private comecarCena(tipo: TipoCena, quem: string): void {
    const w = this.world;
    const g = this.gato;
    if (w.calm) {
      // movimento reduzido: só o estado final, rápido (cara feliz / pelo arrepiado), sem andar até o gato
      if (tipo === 'carinho') {
        g.ronronar(true);
        w.avatars.get(quem)?.pet(w);
      } else {
        g.arrepiar(3);
        w.minis.get(quem)?.shake(w);
      }
      this.cenaFim = this.relogio;
      return;
    }
    if (tipo === 'carinho') {
      const a = w.avatars.get(quem);
      const lado = a && a.x < g.x ? -1 : 1;
      if (!a?.irFazer(w, { x: g.x + lado * 9, y: g.y })) return;
    }
    g.esperar(8);
    this.cena = novaCena(tipo, quem);
  }

  private passoDaCena(c: Cena, dt: number): void {
    const w = this.world;
    const g = this.gato;
    const gatoOk = !g.noColo && g.fase !== 'caindo' && !this.bola;
    if (c.tipo === 'carinho') {
      const a = w.avatars.get(c.quem);
      const ok = gatoOk && !!a?.disponivel && (c.fase !== 'indo' || g.noChao);
      const r = passoDaCena(c, dt, ok, !!a && pertoDoGato(a, g));
      if (r === 'desistiu' || r === 'acabou') {
        this.encerrarCena();
        return;
      }
      if (r === 'chegou') {
        // os dois felizes: corações dele, ronrono do gato
        g.esperar(5, a!);
        a!.parar(4.5, g);
        a!.pet(w);
        g.ronronar(false);
      } else if (c.fase === 'agindo' && Math.floor(c.t / 1.5) !== Math.floor((c.t - dt) / 1.5)) {
        a!.pet(w);
        g.ronronar(false);
      }
      if (c.fase === 'indo') {
        g.esperar(2);
        // parou longe (o caminho vai de quadradinho em quadradinho): chega mais perto
        if (!a!.path.length && Math.floor(c.t / 0.5) !== Math.floor((c.t - dt) / 0.5)) a!.irFazer(w, { x: g.x + (a!.x < g.x ? -9 : 9), y: g.y });
      }
      return;
    }
    // agente secreto incomodando: rodeia e cutuca, o gato arrepia, dá uma patada e foge; o agente se assusta
    const m = w.minis.get(c.quem);
    const ok = gatoOk && !!m && !m.dying && !m.held && m.dropT < 0;
    const r = passoDaCena(c, dt, ok, !!m && pertoDoGato(m, g));
    if (r === 'desistiu' || r === 'acabou') {
      this.encerrarCena();
      return;
    }
    if (c.fase === 'indo') {
      m!.visita = { x: g.x + (m!.x < g.x ? -10 : 10), y: g.y + 2 };
      g.esperar(2);
      return;
    }
    if (c.fase === 'agindo') {
      m!.visita = pontoRodeando(g, c.t);
      g.esperar(2, m!);
      // as cutucadas vão deixando o gato arrepiado
      if (c.t > 1.2) g.arrepiar(0.5);
      return;
    }
    if (r === 'patada') {
      // a patada: o agente leva susto e volta correndo para o chefe
      g.arrepiar(PATADA_S + 2);
      g.esperar(0.4, m!);
      m!.shake(w);
      m!.visita = null;
      m!.homing = true;
      this.onQuique?.(true);
    }
    if (c.t > 0.35 && c.t - dt <= 0.35) {
      // e o gato foge para longe
      const l = w.layout;
      g.fugir(l, l.grid.randomFree(rand, l.wallH + 10), w.calm);
    }
  }

  private encerrarCena(): void {
    const c = this.cena;
    if (c?.tipo === 'agente') {
      const m = this.world.minis.get(c.quem);
      if (m && m.visita) {
        m.visita = null;
        m.homing = true;
      }
    }
    if (c) this.cenaFim = this.relogio;
    this.cena = null;
  }

  private passoDaBola(dt: number): void {
    const b = this.bola;
    if (!b || b.segura) return;
    const w = this.world;
    if (b.voo) {
      this.passoDoVoo(b, b.voo, dt);
      return;
    }
    if (this.guarda) {
      // ainda rolando enquanto ele vai até ela (ninguém mais chuta)
      if (!b.carregada && passoDaBola(b, dt, this.chao, w.calm).includes('bateu')) this.onQuique?.(false);
      this.passoDaGuarda(b, this.guarda, dt);
      return;
    }
    const eventos = passoDaBola(b, dt, this.chao, w.calm);
    if (eventos.includes('quicou') || eventos.includes('bateu')) this.onQuique?.(false);
    if (!w.calm) {
      // bolada: quem está no caminho se assusta
      const alvos = [...w.avatars.values()].filter((a) => a.mode !== 'saindo' && !a.held && !a.seated);
      const i = colisaoComClaudinhos(b, alvos);
      if (i >= 0) {
        alvos[i].susto(w);
        this.onQuique?.(true);
      }
      this.perseguir(dt, b);
    }
    if (b.parada > PARADA_S) {
      // parada há muito tempo: volta para a lixeira
      this.bola = null;
      this.perseguidor = null;
    }
  }

  /** Claudinhos de folga e o gato correm atrás da bolinha devagar e chutam de volta. */
  private perseguir(dt: number, b: Bola): void {
    const w = this.world;
    const l = w.layout;
    const meio = { x: l.W / 2, y: (l.wallH + l.H) / 2 };
    // alcançou: chuta
    const quem = this.perseguidor === 'gato' ? this.gato : this.perseguidor ? w.avatars.get(this.perseguidor) : undefined;
    if (quem && this.perseguidor && b.z < 3 && Math.hypot(quem.x - b.x, (quem.y - b.y) * 1.4) < 7) {
      chute(b, quem, meio, rand);
      if (quem !== this.gato) (quem as Avatar).hop(w);
      this.onQuique?.(false);
      const r = this.cansaco.chutou(this.perseguidor, this.relogio);
      this.perseguidor = null;
      this.olharBola = 1.2;
      // festa demais: um claudinho de folga guarda a bolinha sozinho (ninguém de folga: só param de correr)
      if (r.guardar) this.comecarGuarda();
      return;
    }
    if (this.cansaco.encerrada) {
      this.perseguidor = null;
      return;
    }
    this.olharBola -= dt;
    if (this.olharBola > 0) return;
    this.olharBola = 0.7;
    if (b.z > 4 || velocidade(b) > 45) return;
    // ainda indo: atualiza o alvo; desistiu (ou foi pego no colo): escolhe outro
    if (this.perseguidor === 'gato') {
      if (this.gato.atividade?.tipo === 'bola' && this.gato.fase === 'indo') {
        this.gato.perseguir(l, { x: b.x, y: b.y });
        return;
      }
      this.perseguidor = null;
    } else if (this.perseguidor) {
      const a = w.avatars.get(this.perseguidor);
      if (a && a.path.length && a.perseguir(w, { x: b.x, y: b.y })) return;
      this.perseguidor = null;
    }
    const ocupados = this.ocupados();
    const candidatos = [...w.avatars.values()]
      .filter((a) => deFolga(a.info) && a.mode === 'livre' && !a.busy && !a.seated && !this.cansaco.cansado(a.id, this.relogio) && !ocupados.has(a.id))
      .sort((x, y) => Math.hypot(x.x - b.x, x.y - b.y) - Math.hypot(y.x - b.x, y.y - b.y));
    if (rand() < 0.35 && !this.cena && !this.cansaco.cansado('gato', this.relogio) && this.gato.perseguir(l, { x: b.x, y: b.y })) {
      this.perseguidor = 'gato';
      return;
    }
    for (const a of candidatos) {
      if (a.perseguir(w, { x: b.x, y: b.y })) {
        this.perseguidor = a.id;
        return;
      }
    }
  }

  // -------------------------------------------------------------------------
  // bolinha e lixeira

  /** Clique na lixeira: sai uma bolinha (uma de cada vez). Devolve false se já há uma na sala. */
  tirarDaLixeira(): boolean {
    if (this.bola) return false;
    const l = this.world.layout;
    const c = lixeiraDe(l);
    const calm = this.world.calm;
    const b: Bola = {
      x: c.boca.x, y: c.boca.y + (calm ? 8 : 0), z: calm ? 0 : 8,
      vx: calm ? 0 : -(30 + rand() * 30), vy: calm ? 0 : 25 + rand() * 20, vz: calm ? 0 : 70,
      parada: 0, segura: false, amostras: [], voo: null, carregada: false,
    };
    assentar(b, this.chao);
    this.bola = b;
    this.guarda = null;
    this.cansaco.novaRodada();
    return true;
  }

  // -------------------------------------------------------------------------
  // guardar a bolinha

  /** A bolinha está na sala (fora da lixeira e não voando para dentro dela). */
  get bolaFora(): boolean {
    return !!this.bola && !this.bola.voo;
  }

  /**
   * Joga a bolinha na lixeira num arco (movimento reduzido: some direto). `texto` sobe da lixeira quando ela
   * entra. Devolve false sem bolinha na sala.
   */
  jogarNaLixeira(texto = '+1'): boolean {
    const b = this.bola;
    if (!b || b.voo) return false;
    this.largarGuarda();
    this.perseguidor = null;
    if (this.world.calm) {
      this.bola = null;
      return true;
    }
    b.segura = false;
    b.vx = b.vy = b.vz = 0;
    b.voo = novoVoo({ x: b.x, y: b.y, z: b.z }, alvoNaLixeira(this.world.layout), texto);
    return true;
  }

  /** Quem pode guardar agora (de folga, solto e à toa), para a escolha do mais perto. */
  private candidatos(): Candidato[] {
    return [...this.world.avatars.values()].map((a) => ({
      id: a.id,
      x: a.x,
      y: a.y,
      livre: deFolga(a.info) && a.disponivel,
    }));
  }

  /**
   * Manda o claudinho de folga mais perto guardar a bolinha: anda até ela, pega, leva e solta na lixeira.
   * Ninguém de folga: a bolinha vai sozinha para a lixeira (`quem: null`). Movimento reduzido: guardada na
   * hora. Devolve null sem bolinha na sala.
   */
  mandarGuardar(): Guardou {
    const b = this.bola;
    if (!b || b.voo) return null;
    if (this.guarda) return { quem: this.guarda.quem };
    b.segura = false;
    const quem = this.comecarGuarda();
    if (!quem) this.jogarNaLixeira();
    return { quem };
  }

  /** Começa a guarda com o mais perto que aceitar ir. Devolve quem foi, ou null. */
  private comecarGuarda(): string | null {
    const b = this.bola;
    if (!b) return null;
    const w = this.world;
    const ocupados = this.ocupados();
    let cs = this.candidatos().map((c) => ({ ...c, livre: c.livre && !ocupados.has(c.id) }));
    for (;;) {
      const id = escolherGuardador(cs, b);
      if (!id) return null;
      if (w.calm) {
        // movimento reduzido: ninguém anda até lá, direto ao estado final
        this.bola = null;
        this.perseguidor = null;
        return id;
      }
      if (w.avatars.get(id)?.irFazer(w, { x: b.x, y: b.y })) {
        this.guarda = novaGuarda(id);
        this.perseguidor = null;
        this.repetir = 0.6;
        return id;
      }
      cs = cs.filter((c) => c.id !== id);
    }
  }

  /** A guarda acabou ou foi cancelada: a bolinha (se estava na mão) fica onde está. */
  private largarGuarda(): void {
    if (this.bola) this.bola.carregada = false;
    this.guarda = null;
  }

  private passoDaGuarda(b: Bola, g: Guarda, dt: number): void {
    const w = this.world;
    const a = w.avatars.get(g.quem);
    const ok = !!a && a.mode === 'livre' && !a.busy && !a.seated && !a.errand;
    const frente = frenteDaLixeira(w.layout);
    const r = passoDaGuarda(g, dt, ok ? a! : null, b, frente);
    if (r === 'desistiu' || r === 'soltou') {
      // chegou (ou não deu: foi trabalhar, ficou preso): a bolinha sai da mão dele e vai para a lixeira
      if (b.carregada && a) {
        b.x = a.x + 4;
        b.y = a.y + 0.5;
      }
      if (r === 'soltou') a!.hop(w);
      this.jogarNaLixeira();
      return;
    }
    if (r === 'pegou') {
      b.carregada = true;
      a!.irFazer(w, frente);
      this.repetir = 0.6;
    }
    if (b.carregada) {
      // nas mãos, na frente dele
      b.x = a!.x + 4;
      b.y = a!.y + 0.5;
      b.z = 11;
      b.vx = b.vy = b.vz = 0;
    }
    b.parada = 0;
    // de vez em quando acerta o caminho (a bolinha rolou, ele parou no meio)
    this.repetir -= dt;
    if (this.repetir <= 0) {
      this.repetir = 0.6;
      a!.irFazer(w, g.fase === 'indo' ? { x: b.x, y: b.y } : frente);
    }
  }

  private passoDoVoo(b: Bola, v: Voo, dt: number): void {
    const entrava = v.t >= v.dur;
    v.t += dt;
    const p = pontoDoVoo(v, v.t);
    b.x = p.x;
    b.y = p.y;
    b.z = p.z;
    if (p.entrando && !entrava) {
      this.onQuique?.(false);
      const c = lixeiraDe(this.world.layout);
      this.world.emit({ x: c.x + c.w / 2, y: c.y - 7, vx: 0, vy: -12, life: 0, max: 1.1, kind: 'texto', glyph: v.texto });
    }
    if (vooAcabou(v)) {
      this.bola = null;
      this.guarda = null;
    }
  }

  pegarBola(x: number, y: number, t: number): void {
    const b = this.bola;
    if (!b || b.voo) return;
    this.largarGuarda();
    b.segura = true;
    b.amostras = [{ x, y, t }];
    this.perseguidor = null;
    this.segurarBola(x, y, t);
  }

  segurarBola(x: number, y: number, t: number): void {
    const b = this.bola;
    if (!b || !b.segura) return;
    const l = this.world.layout;
    b.x = Math.min(Math.max(x, 3), l.W - 3);
    b.y = Math.min(Math.max(y + 8, l.wallH + 3), l.H - 3);
    b.z = this.world.calm ? 0 : 8;
    b.vx = b.vy = b.vz = 0;
    b.parada = 0;
    b.amostras.push({ x, y, t });
    if (b.amostras.length > 8) b.amostras.shift();
  }

  /** Soltou a bolinha em cima da lixeira: cesta! (movimento reduzido: só some). */
  encestar(): boolean {
    const b = this.bola;
    if (!b) return false;
    b.segura = false;
    return this.jogarNaLixeira('CESTA!');
  }

  /** Solta: arremessa com a velocidade do ponteiro (movimento reduzido: só vai ao chão). */
  soltarBola(): void {
    const b = this.bola;
    if (!b || !b.segura) return;
    b.segura = false;
    if (this.world.calm) {
      b.z = 0;
      assentar(b, this.chao);
      return;
    }
    const v = velocidadeDoArremesso(b.amostras);
    b.vx = v.vx;
    b.vy = v.vy;
    b.vz = 20;
    assentar(b, this.chao);
  }

  // -------------------------------------------------------------------------
  // entrada

  /** O que há de brincadeira debaixo do ponto (px do mundo); o que está por cima ganha. */
  alvoEm(x: number, y: number): AlvoBrincadeira | null {
    const l = this.world.layout;
    if (this.bola && !this.bola.voo && naBola(this.bola, x, y)) return { kind: 'bola' };
    if (noGato(this.gato, x, y)) return { kind: 'gato' };
    if (naLixeira(l, x, y)) return { kind: 'lixeira' };
    if (this.mural && noMural(this.mural, x, y)) return { kind: 'mural', bilhete: bilheteEm(this.mural, this.bilhetes, x, y) };
    return null;
  }

  // -------------------------------------------------------------------------
  // desenho

  /** O mural (na parede): por cima do fundo, antes das pessoas. */
  desenharParede(ctx: CanvasRenderingContext2D, realce: string | null, todo: boolean): void {
    if (this.mural) desenharMural(ctx, this.mural, this.bilhetes, realce, todo);
  }

  /** O que vai na ordem de profundidade com as pessoas e as mesas. */
  itens(ctx: CanvasRenderingContext2D, realce: AlvoBrincadeira | null): Array<{ y: number; draw: () => void }> {
    const l = this.world.layout;
    const out: Array<{ y: number; draw: () => void }> = [];
    out.push({ y: l.wallH + 3, draw: () => desenharLixeira(ctx, l, realce?.kind === 'lixeira') });
    if (l.plant) {
      const p = l.plant;
      out.push({ y: p.y + 27, draw: () => desenharPlanta(ctx, p.x, p.y, this.estagio, this.murcha) });
    }
    for (const p of this.papeis) {
      out.push({
        y: p.alto > 0 ? p.y : p.t >= PAPEL_QUEDA ? p.para.y - 1 : p.y,
        draw: () => {
          const y = Math.round(p.y - p.alto);
          retangulo(ctx, Math.round(p.x), y, 4, 2, P.paper);
          retangulo(ctx, Math.round(p.x) + 1, y + 1, 2, 1, P.gray);
        },
      });
    }
    const g = this.gato;
    out.push({ y: g.fundo + 0.2, draw: () => desenharGato(ctx, g, realce?.kind === 'gato') });
    const b = this.bola;
    if (b) {
      // no fim do voo, a bolinha passa para trás da lixeira (entra pela boca)
      const atras = !!b.voo && b.voo.t > b.voo.dur * 0.6;
      out.push({ y: atras ? l.wallH + 2.9 : b.y + 0.1, draw: () => desenharBola(ctx, b, realce?.kind === 'bola') });
    }
    return out;
  }
}
