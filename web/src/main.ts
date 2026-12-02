// A sala: liga dados, mundo, desenho e interface.

import './styles.css';
import type { AppConfig, SessionInfo } from '../../shared/types.ts';
import { DEFAULT_CONFIG } from '../../shared/types.ts';
import { isCostume } from '../../shared/costume.ts';
import { pickVisible } from '../../shared/visibility.ts';
import { api, connectEvents, type PonteResumo } from './api.ts';
import { Avatar, MiniAgent, World } from './actors.ts';
import { PressGesture, clampDrop, pickAt, type AvatarHit, type Hit } from './drag.ts';
import { HAT_BOX, HAT_LIFT, onFloorHat, pickHat, soltouSobreODono, type HatHit } from './hat.ts';
import {
  computeLayout, dayPhase, drawChair, drawDesk, drawNight, drawStars, isNight, lampOf, renderShade, renderStatic, trocarBarra,
  type DayPhase, type Layout, type Light,
} from './room.ts';
import { ANCHOR_X, ANCHOR_Y, MINI_ANCHOR_X, MINI_ANCHOR_Y, activityBubble, angerMark, angryBubble, cupSprite, doubtBubble, envelopeSprite, exclaimBubble, hatSprite, heartSprite, papoBubble } from './sprites.ts';
import {
  arquivosDeHoje, dePijama, deFolga, deveAcenar, fimDoExpediente, inicioDaDuvida, nivelDaBagunca, quemFala,
} from './rotina.ts';
import { drawText, fit, measure, textSprite } from './font.ts';
import { CHIP_PAD_LEFT, CHIP_STRIPE, chipScale, chipSize, chipText, overlaps, placeLabels, type LabelReq, type Rect } from './labels.ts';
import { P, STATE_COLOR } from './palette.ts';
import { Drawer } from './ui/drawer.ts';
import { MenuSala, opcoesDaBola, opcoesDaLixeira, opcoesDoAgente, opcoesDoClaudinho, type AcaoAgente, type AcaoBola, type AcaoClaudinho, type AcaoLixeira } from './ui/menu.ts';
import { ConfigPanel } from './ui/config.ts';
import { toast } from './ui/toast.ts';
import { DEMO_N, FORCED_HOUR, SHOWCASE, demoBilhetes, demoDia, demoSessions, drawShowcase } from './demo.ts';
import type { DiaResposta } from '../../shared/types.ts';
import {
  carregarAvisadas, carregarBravos, chaveAvisada, claudeDoDia, conquistasDe, conquistasNovas, criterioDoDia, diaLocal, eventosNovos,
  numerosZerados, salvarAvisadas, somarBravo, valorNoQuadro, type Concorrente, type Efeito, type Numeros, type Vistos,
} from './dia.ts';
import { CONFETE, QUADRINHO, caixaDaPlaquinha, drawMolduraQuadro, drawQuadrinhoDoDia, drawTituloQuadro, selo as seloSprite, textoDaPlaquinha, type RostoDoDia } from './enfeites.ts';
import { DiaPainel } from './ui/dia.ts';
import { faixasCruzadas, pct, planoDaSala, type Plano } from './consumo.ts';
import { drawTelao } from './telao.ts';
import { ConsumoPainel, linhasDe } from './ui/consumo.ts';
import { ChamarPainel, avisoChamada } from './ui/chamar.ts';
import { avisoEntrou } from './ui/nova.ts';
import { Brincadeiras, type AlvoBrincadeira } from './brincadeiras.ts';
import { naCesta } from './cesta.ts';
import { lixeiraDe } from './bola.ts';
import { commitsDeHoje, estagioDaPlanta, murcha, ultimoTrabalho } from './planta.ts';
import { dicaDoBilhete, envioDoBilhete, type BilheteSala } from './mural.ts';
import { MuralPainel } from './ui/mural.ts';
import { BarraRecolhivel } from './ui/barra.ts';
import { baixarPng, flash, montarPolaroid, nomeDaFoto } from './foto.ts';
import { attentionCount, isUnread, loadSeen, markSeen, newlyUnread, pageTitle, pruneSeen, saveSeen, seedSeen, type Seen } from './unread.ts';

const canvas = document.getElementById('sala') as HTMLCanvasElement;
const sctx = canvas.getContext('2d')!;
const worldCanvas = document.createElement('canvas');
const wctx = worldCanvas.getContext('2d')!;

let sessions: SessionInfo[] = [];
let config: AppConfig = { ...DEFAULT_CONFIG };
let ponte: PonteResumo = {};
let layout: Layout = computeLayout(800, 600, 6);
let world = new World(layout);
let staticBg: HTMLCanvasElement | null = null;
let shade: HTMLCanvasElement | null = null;
let phase: DayPhase = phaseNow();
let dpr = 1;
/** debaixo do ponteiro: um claudinho, um agente secreto ou o chapéu de um claudinho (`id` do dono) */
let hover: { kind: 'avatar' | 'mini' | 'hat'; id: string } | null = null;
/** brincadeira debaixo do mouse (gato, bolinha, lixeira, mural) */
let hoverBrinca: AlvoBrincadeira | null = null;
let selected: string | null = null;
let online = true;
/** já chegou a primeira lista do servidor (antes disso, a sala vazia não é "vazia") */
let gotSessions = false;
/** resposta vista por sessão (pontinho azul); a demonstração não lê nem grava o navegador */
let seen: Seen | null = DEMO_N ? null : loadSeen();
/** quem está com resposta não lida agora */
let unread = new Set<string>();
/** a primeira avaliação não toca o plim (o que chegou com a sala fechada só acende o ponto) */
let unreadPrimed = false;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
world.calm = reduceMotion;
world.onLand = (a) => {
  if (config.sound) thud(a instanceof MiniAgent);
};
// gato, bolinha de papel, lixeira, plantinha e mural (só enfeite)
const brinca = new Brincadeiras(world);
brinca.baguncaDe = (id) => baguncaDe(id, diaLocal(new Date()));
brinca.onQuique = (forte) => {
  if (config.sound) thud(!forte);
};
// demonstração: ?demo=N&gato=carinho (ou agente) força a cena rara com o gato (repete a cada 15 s)
{
  const cena = DEMO_N ? new URLSearchParams(location.search).get('gato') : null;
  if (cena === 'carinho' || cena === 'agente') brinca.forcarCena = cena;
}

/** Agora, pela hora local do navegador (ou a de ?hora=N). */
function horaAgora(): Date {
  const d = new Date();
  if (FORCED_HOUR !== null) d.setHours(FORCED_HOUR, 0, 0, 0);
  return d;
}

function phaseNow(): DayPhase {
  return dayPhase(horaAgora());
}

const drawer = new Drawer(document.getElementById('gaveta')!);
drawer.onClose = () => {
  selected = null;
};
drawer.conquistasDe = (id) => conquistasDe(numerosDe(id));
// "Mudar apelido" no crachá: troca o nome da lista da ponte (a plaquinha e o crachá)
drawer.onRenomear = async (s, nome) => {
  const r = await api.renomear(s.id, nome);
  toast(r.nome ? `Agora é “${r.nome}”.` : 'Apelido tirado: volta o título da conversa.');
};
// "Tirar da sala" no crachá (já confirmado lá): sai da lista da ponte; o servidor esconde na hora
drawer.onTirar = async (s) => {
  const rotulo = labelOf(s);
  await api.tirarDaSala(s.id);
  toast(`“${rotulo}” saiu da sala.`);
};
// "Chamar": as conversas deste PC fora da sala; escolher uma põe na lista da ponte
const chamar = new ChamarPainel(document.getElementById('chamar')!, {
  buscar: () => api.candidatas(),
  chamar: async (id, nome) => {
    await api.chamarConversa(id, nome);
  },
  chamou: (rotulo) => toast(avisoChamada(rotulo), 7000),
  nova: {
    pastas: () => api.pastas(),
    estado: () => api.novaEstado(),
    abrir: (pasta, nome, primeira) => api.novaConversa(pasta, nome, primeira),
    cancelar: () => api.novaCancelar(),
    escolherPasta: () => api.escolherPasta(),
    // o servidor diz o que funciona no PC dele: app ou terminal, e se há janela de pastas
    capacidades: () => api.versao(),
  },
});
/** o último "entrou" já avisado (o evento pode repetir) */
let novaAvisada = 0;
// consumo: limites do plano (da conta), contexto de cada um; telão na parede e painel
let plano: Plano | null = null;
const limitesVistos = new Map<string, number>();
const painelConsumo = new ConsumoPainel(document.getElementById('consumo')!, () => api.consumo());
/** mouse em cima do telão */
let sobreTelao = false;

// Claude do dia e conquistas: os números de hoje (servidor) e as vezes bravo (só desta sala, por dia)
let numerosDia: DiaResposta | null = null;
let numerosErro: string | undefined;
/** o dia local das contas guardadas no navegador (bravos e conquistas avisadas) */
let diaAtual = diaLocal(new Date());
let bravos: Record<string, number> = DEMO_N ? {} : carregarBravos(diaAtual);
let avisadas = DEMO_N ? new Set<string>() : carregarAvisadas(diaAtual);
/** a primeira olhada nas conquistas (as que chegaram com a sala fechada só avisam, sem brilho) */
let conquistasPrimed = false;
/** commit, push, testes e erro já vistos de cada sessão: só o que vier depois da abertura anima */
const vistos: Vistos = new Map();
const abertaEm = Date.now();
const painelDia = new DiaPainel(document.getElementById('dia')!);
painelDia.onAbrir = () => buscarDia();
/** mouse em cima do quadrinho do Claude do dia */
let sobreQuadrinho = false;

const panel = new ConfigPanel(document.getElementById('ajustes')!, config, (cfg) => {
  config = cfg;
  applySessions();
  api.saveConfig(cfg).then(
    (saved) => {
      config = saved;
      panel.setConfig(saved);
    },
    (err) => toast(`Não salvei os ajustes: ${(err as Error).message}.`, 6000),
  );
});

// ---------------------------------------------------------------------------
// Dados

function labelOf(s: SessionInfo): string {
  return s.ponteNome?.trim() || config.sessions[s.id]?.label || s.title;
}
function costumeOf(s: SessionInfo): string {
  const c = config.sessions[s.id]?.costume;
  return isCostume(c) ? c : s.costume;
}
/** No modo demonstração a sala mostra todos os inventados, sem mexer no ajuste salvo. */
function roomConfig(): AppConfig {
  return DEMO_N ? { ...config, onlyRecent: false, maxAvatars: Math.max(config.maxAvatars, DEMO_N) } : config;
}
function visibleNow(): SessionInfo[] {
  return pickVisible(sessions, roomConfig(), Date.now());
}

function deskCount(): number {
  return Math.max(6, Math.min(30, Math.max(roomConfig().maxAvatars, world.avatars.size)));
}

/** Faixa de baixo coberta pela barra de controles, em px de tela (no retrato a copa fica acima dela). */
function controlsReserve(): number {
  const bar = document.querySelector('.barra');
  if (!bar) return 0;
  const r = bar.getBoundingClientRect();
  return Math.max(0, Math.round((window.innerHeight - r.top + 8) * dpr));
}

/** A faixa de baixo com que a sala foi montada por último (muda quando a barra abre no celular). */
let reservaUsada = 0;

function rebuildLayout(n: number): void {
  reservaUsada = controlsReserve();
  layout = computeLayout(canvas.width, canvas.height, n, reservaUsada, controlsRect());
  worldCanvas.width = layout.W;
  worldCanvas.height = layout.H;
  world.setLayout(layout);
  brinca.setLayout(layout);
  // o fim do expediente continua, com os lugares da sala nova
  if (world.roda) world.roda = world.montarRoda([...world.roda.keys()]);
  staticBg = renderStatic(layout, phase, true);
  shade = renderShade(layout, phase);
}

function relayout(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  rebuildLayout(deskCount());
}

/**
 * A barra abriu ou recolheu. Se a faixa de baixo mudou (no celular a barra aberta ocupa duas linhas),
 * a sala é montada de novo como num resize; senão as mesas ficam e só o chão embaixo dela muda: quem
 * estava ali sai andando.
 */
function barraMudou(): void {
  if (!canvas.width || !canvas.height) return;
  if (controlsReserve() !== reservaUsada) {
    rebuildLayout(deskCount());
    return;
  }
  if (trocarBarra(layout, controlsRect())) world.saiDeBaixoDaBarra();
}

let lastDoubt = new Set<string>();
let firstLoad = true;
function applySessions(): void {
  const visible = visibleNow();
  const ids = new Set(visible.map((s) => s.id));
  const now = Date.now();

  // quem saiu vai até a porta
  for (const a of world.avatars.values()) {
    if (!ids.has(a.id) && a.mode !== 'saindo') {
      a.mode = 'saindo';
      world.release(a);
      a.go(world, layout.door);
    }
  }
  const needDesks = Math.max(6, visible.length);
  if (needDesks > layout.desks.length) rebuildLayout(Math.min(30, needDesks));
  for (const s of visible) {
    let a = world.avatars.get(s.id);
    if (!a) {
      // na primeira carga já estão na sala; depois, quem chega entra pela porta
      const start = firstLoad ? world.freePoint(null) : { ...layout.door };
      a = new Avatar(s, start);
      world.avatars.set(s.id, a);
      world.assignDesk(a);
      if (firstLoad) a.mode = 'livre';
      else {
        world.puff(a.x, a.y - 8);
        a.go(world, { x: layout.door.x - 10 - Math.random() * 30, y: layout.door.y + 12 + Math.random() * 10 });
      }
    } else if (a.mode === 'saindo') {
      a.mode = 'livre';
      a.path = [];
    }
    a.update(s, costumeOf(s), labelOf(s), now);

    // agentes secretos: um por subagente ativo
    const keys = new Set(s.subagents.map((sub) => `${s.id}:${sub.toolUseId}`));
    s.subagents.forEach((sub, i) => {
      const k = `${s.id}:${sub.toolUseId}`;
      if (!world.minis.has(k)) {
        const m = new MiniAgent(a!, sub, i);
        world.minis.set(k, m);
        world.puff(m.x, m.y - 5);
        a!.hop(world);
      } else world.minis.get(k)!.sub = sub;
    });
    for (const [k, m] of world.minis) if (m.parentId === s.id && !keys.has(k)) m.dying = true;
  }
  for (const m of world.minis.values()) if (!ids.has(m.parentId)) m.dying = true;
  if (sessions.length) firstLoad = false;

  // plim para quem acabou de ficar com dúvida
  const doubt = new Set(visible.filter((s) => s.state === 'DUVIDA').map((s) => s.id));
  const newDoubt = [...doubt].filter((id) => !lastDoubt.has(id));
  if (config.sound && newDoubt.length) plim();
  lastDoubt = doubt;
  updateUnread(visible, newDoubt);

  if (drawer.openId) {
    const s = sessions.find((x) => x.id === drawer.openId);
    // a ponte caiu (ou a sessão saiu da lista): o servidor já não mostra nada dela
    if (!s && gotSessions) drawer.close();
    else drawer.update(s, s ? labelOf(s) : '', s ? costumeOf(s) : '');
  }
  panel.setSessions(sessions);
  updateConsumo(visible);
  updateTitle(visible);
  updateEmpty();
  for (const e of eventosNovos(vistos, visible, abertaEm)) animarEfeito(e);
  atualizarDia();
  atualizarRotina(visible);
}

// ---------------------------------------------------------------------------
// A sala reagindo ao trabalho: pijama, cansaço do contexto, /compact, fim do expediente e aceno na porta

/** desde quando cada conversa está com dúvida (ms) */
const duvidaDesde = new Map<string, number>();
/** conversas já vistas por esta página (a dúvida de quem chegou com ela aberta conta do último movimento) */
const conhecidas = new Set<string>();
/** o crachá foi aberto durante esta dúvida: não acena mais até a próxima */
const crachaNaDuvida = new Set<string>();
/** o toque do aceno já tocou nesta dúvida */
const acenoTocou = new Set<string>();

function atualizarRotina(visible: SessionInfo[] = visibleNow()): void {
  const agora = Date.now();
  const hora = horaAgora().getHours();
  for (const s of visible) {
    const a = world.avatars.get(s.id);
    if (!a) continue;
    a.pijama = dePijama(hora, s);
  }

  // fim do expediente: todos de folga há mais de 2 min, depois das 17h
  const roda = fimDoExpediente(visible, agora, hora) ? visible.filter((s) => deFolga(s)).map((s) => s.id).sort() : null;
  world.setRoda(roda);

  // aceno na porta: dúvida esquecida há mais de 5 min (até a dúvida acabar ou abrirem o crachá dele)
  const vivos = new Set(visible.map((s) => s.id));
  const acenam: string[] = [];
  for (const s of visible) {
    const desde = inicioDaDuvida(duvidaDesde.get(s.id), s, agora, !conhecidas.has(s.id));
    conhecidas.add(s.id);
    if (desde === undefined) {
      duvidaDesde.delete(s.id);
      crachaNaDuvida.delete(s.id);
      acenoTocou.delete(s.id);
      continue;
    }
    duvidaDesde.set(s.id, desde);
    if (drawer.openId === s.id) crachaNaDuvida.add(s.id);
    if (deveAcenar(desde, agora, crachaNaDuvida.has(s.id))) acenam.push(s.id);
  }
  for (const id of [...duvidaDesde.keys()]) if (!vivos.has(id)) duvidaDesde.delete(id);
  for (const id of [...world.acenam]) if (!acenam.includes(id)) world.acenam.delete(id);
  for (const id of acenam) {
    if (world.acenam.has(id)) continue;
    world.acenam.add(id);
    // um toque baixinho, uma vez por dúvida
    if (!acenoTocou.has(id)) {
      acenoTocou.add(id);
      if (config.sound) plim(0.025);
    }
  }
}

/** Nível da bagunça da mesa de alguém (arquivos mexidos hoje). Virou o dia: mesa limpa. */
function baguncaDe(id: string, hoje: string): number {
  return nivelDaBagunca(arquivosDeHoje(numerosDia, id, hoje));
}

// ---------------------------------------------------------------------------
// Claude do dia, conquistas e comemorações

/** Os números de hoje de um claudinho: os do servidor e as vezes que ficou bravo aqui. */
function numerosDe(id: string): Numeros {
  const d = numerosDia?.sessoes.find((x) => x.sessionId === id);
  const n: Numeros = { ...numerosZerados(), bravo: bravos[id] ?? 0 };
  if (d) {
    n.ferramentas = d.ferramentas;
    n.arquivos = d.arquivos;
    n.agentes = d.agentes;
    n.ativoMs = d.ativoMs;
    n.maiorSequenciaMs = d.maiorSequenciaMs;
    n.madrugador = d.madrugador;
    n.coruja = d.coruja;
    if (d.primeiroEm !== undefined) n.primeiroEm = d.primeiroEm;
  }
  return n;
}

function concorrentes(): Concorrente[] {
  return visibleNow().map((s) => ({ id: s.id, nome: labelOf(s), costume: costumeOf(s), n: numerosDe(s.id) }));
}

/** Virou o dia: as contas do navegador zeram. */
function conferirDia(): void {
  const hoje = diaLocal(new Date());
  if (hoje === diaAtual) return;
  diaAtual = hoje;
  bravos = DEMO_N ? {} : carregarBravos(hoje);
  avisadas = DEMO_N ? new Set() : carregarAvisadas(hoje);
}

/** Painel, crachá e conquistas novas, depois de mudar algum número. */
function atualizarDia(): void {
  conferirDia();
  atualizarPlanta();
  const lista = concorrentes();
  painelDia.atualizar({
    criterio: criterioDoDia(new Date()),
    lista,
    parcial: !!numerosDia?.sessoes.some((x) => x.parcial),
    carregando: !numerosDia && !numerosErro,
    ...(numerosErro && !numerosDia ? { erro: numerosErro } : {}),
  });
  if (!numerosDia) return;
  const novas = conquistasNovas(lista, avisadas);
  const primeira = !conquistasPrimed;
  conquistasPrimed = true;
  if (!novas.length) return;
  for (const q of novas) avisadas.add(chaveAvisada(q.sessionId, q.conquista.id));
  if (!DEMO_N) salvarAvisadas(diaAtual, avisadas);
  // poucas de cada vez: a primeira olhada do dia pode trazer várias
  for (const q of novas.slice(0, 3)) toast(`${q.nome} ganhou: ${q.conquista.nome}`, 6000);
  if (novas.length > 3) toast(`E mais ${novas.length - 3} conquistas hoje.`, 6000);
  if (!primeira) for (const id of new Set(novas.map((q) => q.sessionId))) brilhar(id);
  // as medalhas do crachá aberto mudaram
  const s = drawer.openId ? sessions.find((x) => x.id === drawer.openId) : undefined;
  if (s) drawer.update(s, labelOf(s), costumeOf(s));
}

let buscandoDia = false;
let diaBuscadoEm = 0;
function buscarDia(): void {
  if (DEMO_N) {
    numerosDia = demoDia(sessions);
    atualizarDia();
    return;
  }
  if (buscandoDia || Date.now() - diaBuscadoEm < 5000) return;
  buscandoDia = true;
  diaBuscadoEm = Date.now();
  api
    .dia()
    .then(
      (r) => {
        numerosDia = r;
        numerosErro = undefined;
      },
      (err) => {
        numerosErro = (err as Error).message;
      },
    )
    .finally(() => {
      buscandoDia = false;
      atualizarDia();
    });
}

/** Mais uma vez bravo hoje (só conta quando fica bravo, não quando renova a braveza). */
function contarBravo(id: string): void {
  conferirDia();
  bravos = { ...bravos, [id]: DEMO_N ? (bravos[id] ?? 0) + 1 : somarBravo(id, diaAtual) };
  atualizarDia();
}

const SELO_MS = 4000;

/** Confete e pulinho (commit, push, testes) ou fumacinha do computador (erro). */
function animarEfeito(e: Efeito): void {
  const a = world.avatars.get(e.id);
  if (!a || a.mode === 'saindo') return;
  if (world.calm) {
    a.selo = { tipo: e.tipo === 'erro' ? 'erro' : 'festa', ate: Date.now() + SELO_MS };
    return;
  }
  if (e.tipo === 'erro') {
    // do notebook da mesa, se está sentado nela; senão, da cabeça
    const mesa = a.seated ? a.desk : null;
    const x = mesa ? mesa.cx : a.x;
    const y = mesa ? mesa.top + 14 : headTop(a) - 2;
    for (let i = 0; i < 10; i++) {
      world.emit({ x: x - 3 + Math.random() * 6, y, vx: Math.random() * 8 - 4, vy: -8 - Math.random() * 10, life: -i * 0.08, max: 1 + Math.random() * 0.5, kind: 'fumacaEscura' });
    }
    return;
  }
  const top = headTop(a);
  for (let i = 0; i < 26; i++) {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const v = 30 + Math.random() * 30;
    world.emit({ x: a.x, y: top - 2, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, life: 0, max: 1.2 + Math.random() * 0.6, kind: 'confete', cor: CONFETE[i % CONFETE.length] });
  }
  a.pulinho(world);
}

/** Ganhou conquista com a sala aberta: brilhinho em cima dele (selinho, no movimento reduzido). */
function brilhar(id: string): void {
  const a = world.avatars.get(id);
  if (!a || a.mode === 'saindo') return;
  if (world.calm) {
    a.selo = { tipo: 'festa', ate: Date.now() + SELO_MS };
    return;
  }
  const top = headTop(a);
  for (let i = 0; i < 8; i++) {
    world.emit({ x: a.x - 9 + Math.random() * 18, y: top - 4 - Math.random() * 8, vx: 0, vy: -4, life: -i * 0.15, max: 1, kind: 'brilho' });
  }
  a.pulinho(world);
}

/** O quadrinho do Claude do dia com a plaquinha, em px do mundo (null quando a parede não tem lugar). */
function quadrinhoBox(): { x: number; y: number; w: number; h: number } | null {
  const f = layout.frame;
  if (!f) return null;
  const p = caixaDaPlaquinha(f.x, f.y, textoDaPlaquinha(rostoDoDia() ?? null));
  const x = Math.min(f.x, p.x);
  return { x, y: f.y - 4, w: Math.max(f.x + QUADRINHO.w, p.x + p.w) - x, h: p.y + p.h - (f.y - 4) };
}

/** O quadrinho do Claude do dia em px CSS (para pôr o painel perto dele); sem quadrinho, o quadro de ponto. */
function diaNaTela(): { x: number; y: number; w: number; h: number } | null {
  const t = quadrinhoBox() ?? layout.ponto;
  if (!t) return null;
  const r = canvas.getBoundingClientRect();
  const k = layout.scale / dpr;
  return { x: r.left + t.x * k, y: r.top + t.y * k, w: t.w * k, h: t.h * k };
}

function emCimaDoQuadrinho(dev: { x: number; y: number }): boolean {
  const t = quadrinhoBox();
  if (!t) return false;
  const x = dev.x / layout.scale;
  const y = dev.y / layout.scale;
  return x >= t.x - 1 && x <= t.x + t.w + 1 && y >= t.y - 1 && y <= t.y + t.h + 1;
}

/** Limites do plano e contexto: telão, painel, crachá e o aviso de 80% e 95% (só com som ligado). */
function updateConsumo(visible: SessionInfo[]): void {
  plano = planoDaSala(sessions);
  drawer.plano = plano;
  painelConsumo.atualizar({ plano, linhas: linhasDe(visible, labelOf), nomes: new Map(sessions.map((s) => [s.id, labelOf(s)])), agora: Date.now() });
  const cruzou = faixasCruzadas(plano, limitesVistos);
  if (cruzou.length && config.sound) {
    plim();
    for (const c of cruzou) toast(`Plano: ${c.kind === 'five_hour' ? 'janela de 5 h' : 'semana'} em ${pct(c.pct)}.`, 8000);
  }
}

/** Telão em px CSS (para pôr o painel perto dele). */
function telaoNaTela(): { x: number; y: number; w: number; h: number } | null {
  const t = layout.telao;
  if (!t) return null;
  const r = canvas.getBoundingClientRect();
  const k = layout.scale / dpr;
  return { x: r.left + t.x * k, y: r.top + t.y * k, w: t.w * k, h: t.h * k };
}

function emCimaDoTelao(dev: { x: number; y: number }): boolean {
  const t = layout.telao;
  if (!t) return false;
  const x = dev.x / layout.scale;
  const y = dev.y / layout.scale;
  return x >= t.x - 1 && x <= t.x + t.w + 1 && y >= t.y - 1 && y <= t.y + t.h + 1;
}

/** Pontinho azul: quem terminou a vez com resposta que a pessoa ainda não abriu. */
function updateUnread(visible: SessionInfo[], newDoubt: string[]): void {
  if (!gotSessions && !DEMO_N) return; // antes da primeira lista não há o que semear
  const before = seen;
  let next = seedSeen(seen, sessions);
  // o crachá aberto é a pessoa olhando: o que chega enquanto ele está aberto já nasce visto
  const open = drawer.openId ? sessions.find((x) => x.id === drawer.openId) : undefined;
  if (open) next = markSeen(next, open);
  next = pruneSeen(next, new Set(sessions.map((x) => x.id)));
  seen = next;
  if (next !== before && !DEMO_N) saveSeen(next);
  const now = new Set(visible.filter((x) => isUnread(x, next)).map((x) => x.id));
  const fresh = newlyUnread(unread, now).filter((id) => !newDoubt.includes(id));
  if (unreadPrimed && config.sound && fresh.length) plim();
  unread = now;
  unreadPrimed = true;
}

/** Sem nenhuma sessão com ponte, um bilhete no meio da sala explica o que fazer. */
function updateEmpty(): void {
  const el = document.getElementById('sala-vazia');
  if (!el) return;
  const empty = gotSessions && online && !DEMO_N && !SHOWCASE && sessions.length === 0;
  if (el.hidden === empty) el.hidden = !empty;
}

function updateTitle(visible: SessionInfo[]): void {
  const d = visible.filter((s) => s.state === 'DUVIDA').length;
  // o número da aba: dúvidas e respostas não lidas (a mesma sessão conta uma vez)
  document.title = pageTitle(attentionCount(visible, seen ?? {}));
  // o quadro de ponto, em texto, para leitor de tela
  const w = visible.filter((s) => s.state === 'TRABALHANDO').length;
  const f = visible.length - w - d;
  const sr = document.getElementById('ponto-texto');
  const n = visible.filter((s) => unread.has(s.id)).length;
  const novas = n ? ` ${n === 1 ? '1 resposta nova' : `${n} respostas novas`}.` : '';
  const text = `Ponto: ${w} na lida, ${d} com dúvida, ${f} de folga.${novas}`;
  if (sr && sr.textContent !== text) sr.textContent = text;
}

let audio: AudioContext | null = null;
/** Plim de duas notas; `vol` mais baixo para o toque do aceno na porta. */
function plim(vol = 0.06): void {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (const [f, at] of [[880, 0], [1318.5, 0.09]] as const) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(vol, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.35);
      o.connect(g).connect(audio.destination);
      o.start(t + at);
      o.stop(t + at + 0.4);
    }
  } catch {
    /* sem áudio */
  }
}

/** Tumzinho grave de quem é solto no chão: seno curto descendo de tom (o do agente, mais agudo e baixinho). */
function thud(small = false): void {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(small ? 260 : 150, t);
    o.frequency.exponentialRampToValueAtTime(small ? 110 : 55, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(small ? 0.05 : 0.09, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.18);
  } catch {
    /* sem áudio */
  }
}

// ---------------------------------------------------------------------------
// Laço: simulação em passo fixo, desenho a cada quadro

const STEP = 1 / 60;
let acc = 0;
let last = performance.now();
let clockT = 0;

function frame(now: number): void {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (SHOWCASE) {
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    drawShowcase(sctx, canvas.width, canvas.height, now / 1000);
    requestAnimationFrame(frame);
    return;
  }
  pollHold(now);
  acc += dt;
  while (acc >= STEP) {
    tick(STEP);
    acc -= STEP;
  }
  clockT += dt;
  if (clockT > 30) {
    clockT = 0;
    const p = phaseNow();
    if (p !== phase) {
      phase = p;
      staticBg = renderStatic(layout, phase, true);
      shade = renderShade(layout, phase);
    }
  }
  draw(now / 1000);
  requestAnimationFrame(frame);
}

function tick(dt: number): void {
  for (const a of world.avatars.values()) {
    a.step(dt, world);
  }
  // o gato pousou depois de solto: poeirinha e o tum baixinho
  if (brinca.step(dt) === 'pousou') {
    if (!world.calm) world.dust.burst(brinca.gato.x, brinca.gato.y, 5, Math.random, true);
    if (config.sound) thud(true);
  }
  world.separate(dt);
  for (const [id, a] of world.avatars) {
    if (a.gone) {
      world.avatars.delete(id);
      world.freeDesk(id);
      world.release(a);
    }
  }
  const byParent = new Map<string, MiniAgent[]>();
  for (const m of world.minis.values()) {
    const l = byParent.get(m.parentId) ?? [];
    l.push(m);
    byParent.set(m.parentId, l);
  }
  for (const l of byParent.values()) l.forEach((m, i) => m.step(dt, world, i, l.length));
  for (const [k, m] of world.minis) if (m.dead) world.minis.delete(k);
  world.stepParticles(dt);
}

// ---------------------------------------------------------------------------
// Desenho

type Drawable = { y: number; draw: () => void };

/** Topo da cabeça (contorno de cima do bloco) em coordenadas do mundo. */
/** Tremidinha de quem está bravo: um pixel para lá e para cá (zero no movimento reduzido). */
function shake(angry: boolean, t: number, phase: number): number {
  if (!angry || reduceMotion) return 0;
  return (Math.floor(t * 14) + phase) % 2;
}

function headTop(a: Avatar): number {
  return a.y - ANCHOR_Y + (a.seated ? 15 : 13) - a.lift;
}

function draw(t: number): void {
  // a página abriu escondida (tamanho zero): espera o resize montar a sala
  if (!staticBg || !staticBg.width || !worldCanvas.width) return;
  const ctx = wctx;
  const night = isNight(phase);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(staticBg, 0, 0);
  if (layout.window) drawStars(ctx, layout.window, phase, t, reduceMotion);
  drawClock(ctx);
  brinca.desenharParede(ctx, hoverBrinca?.kind === 'mural' ? (hoverBrinca.bilhete?.id ?? null) : null, hoverBrinca?.kind === 'mural' && !hoverBrinca.bilhete);

  const occupant = new Map<number, Avatar>();
  for (const a of world.avatars.values()) if (a.desk) occupant.set(a.desk.index, a);

  for (const d of layout.desks) drawChair(ctx, d, !!occupant.get(d.index)?.seated);

  // brilho no chão de quem tem dúvida
  for (const a of world.avatars.values()) {
    if (a.info.state !== 'DUVIDA' || a.mode === 'saindo') continue;
    const pulse = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 4);
    ctx.fillStyle = `rgba(242,193,78,${0.25 + pulse * 0.25})`;
    ellipse(ctx, a.x, a.y, 13 + pulse * 2, 4 + pulse);
  }

  const items: Drawable[] = [];
  const hoje = diaLocal(new Date());
  for (const d of layout.desks) {
    const a = occupant.get(d.index);
    const here = !!a && a.seated;
    const lit = here && a!.mode === 'mesa';
    // a folha que o gato derrubou sai da pilhinha até alguém juntar e trazer de volta
    const bagunca = a ? Math.max(0, baguncaDe(a.id, hoje) - brinca.folhasCaidas(d.index)) : 0;
    items.push({ y: d.baseline, draw: () => drawDesk(ctx, d, here, lit, t, night, bagunca) });
  }
  for (const a of world.avatars.values()) {
    items.push({
      y: a.y,
      draw: () => {
        const lift = a.lift;
        ctx.fillStyle = 'rgba(12,6,3,0.35)';
        ellipse(ctx, a.x, a.y, Math.max(4, 8 - lift * 0.5), 2);
        const img = a.sprite(reduceMotion);
        // bravo: tremidinha de um pixel (nenhuma no movimento reduzido)
        const x = Math.round(a.x - ANCHOR_X) + shake(a.angry, t, 0);
        const y = Math.round(a.y - ANCHOR_Y - lift);
        ctx.drawImage(img, x, y);
        if (hover?.kind === 'avatar' && hover.id === a.id) outline(ctx, img, x, y);
      },
    });
  }
  // chapéus no chão (o que está no ponteiro ou caindo vai por cima de tudo, depois)
  for (const a of world.avatars.values()) {
    const h = a.hat;
    if (!h.busy || h.onHead || h.phase === 'mao' || h.phase === 'caindo') continue;
    items.push({ y: h.y, draw: () => drawHat(ctx, a, t) });
  }
  for (const m of world.minis.values()) {
    items.push({
      y: m.y,
      draw: () => {
        const lift = m.lift;
        ctx.fillStyle = 'rgba(12,6,3,0.32)';
        ellipse(ctx, m.x, m.y, Math.max(3, 5 - lift * 0.3), 1.5);
        const img = m.sprite(reduceMotion);
        const angry = m.angry;
        const x = Math.round(m.x - MINI_ANCHOR_X) + shake(angry, t, 1);
        const y = Math.round(m.y - MINI_ANCHOR_Y - lift);
        ctx.drawImage(img, x, y);
        // bravo: a veia de raiva no alto da cabeça, pulsando
        if (angry) ctx.drawImage(angerMark(reduceMotion ? 0 : Math.floor(t * 4)), Math.round(m.x) + 1, y - 7);
        if (hover?.kind === 'mini' && hover.id === m.key) outline(ctx, img, x, y);
      },
    });
  }
  items.push(...brinca.itens(ctx, hoverBrinca));
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.draw();
  for (const a of world.avatars.values()) if (a.hat.phase === 'mao' || a.hat.phase === 'caindo') drawHat(ctx, a, t);

  drawParticles(ctx);

  // luz: tom da hora, vinheta e, à noite, abajures acesos nas mesas ocupadas
  if (shade) ctx.drawImage(shade, 0, 0);
  if (night) {
    const lights: Light[] = [];
    for (const d of layout.desks) {
      if (!occupant.get(d.index)?.seated) continue;
      const l = lampOf(d);
      lights.push({ x: l.x - 6, y: l.y + 4, r: 30 });
    }
    for (const a of world.avatars.values()) if (a.info.state === 'DUVIDA') lights.push({ x: a.x, y: a.y - 8, r: 20 });
    if (layout.window) lights.push({ x: layout.window.x + layout.window.w / 2, y: layout.wallH + 10, r: 26 });
    if (layout.telao) lights.push({ x: layout.telao.x + layout.telao.w / 2, y: layout.telao.y + layout.telao.h / 2, r: Math.max(layout.telao.w, layout.telao.h) / 2 + 10 });
    drawNight(ctx, layout, phase, lights);
  }
  // balões sobre as cabeças (depois da luz: o "?" continua aceso no escuro)
  const iconFrame = Math.floor(t * 2.5);
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo' || (a.path.length > 0 && a.mode !== 'duvida' && a.mode !== 'porta' && !a.angry)) continue;
    const top = headTop(a);
    if (a.exclaiming) {
      // chacoalhado: o "!" ganha de tudo por um instante
      ctx.drawImage(exclaimBubble(), Math.round(a.x + 6), Math.round(top - 15));
      continue;
    }
    if (a.angry) {
      // bravo: o xingamento ganha da atividade (o "?" da dúvida ainda vem antes)
      if (a.info.state !== 'DUVIDA') {
        const bob = reduceMotion ? 0 : Math.floor(t * 6) % 2;
        ctx.drawImage(angryBubble(), Math.round(a.x + 6), Math.round(top - 16 - bob));
        continue;
      }
    }
    if (a.info.state === 'DUVIDA') {
      const bob = reduceMotion ? 0 : Math.round(Math.abs(Math.sin(t * 5)) * -3);
      ctx.drawImage(doubtBubble(), Math.round(a.x - 7), Math.round(top - 26 + bob));
    } else if (a.mode === 'roda') {
      // fim do expediente: reticências alternando (todas paradas no movimento reduzido)
      const l = world.roda?.get(a.id);
      if (l && (reduceMotion || quemFala(Date.now() / 1000, world.roda!.size) === l.ordem)) {
        ctx.drawImage(papoBubble(), Math.round(a.x + 4), Math.round(top - 11));
      }
    } else if (a.info.activity && (a.mode === 'mesa' || a.mode === 'agentes' || a.mode === 'espera')) {
      ctx.drawImage(activityBubble(a.info.activity.kind, iconFrame), Math.round(a.x + 7), Math.round(top - 13));
    }
  }
  for (const m of world.minis.values()) {
    if (m.exclaiming) ctx.drawImage(exclaimBubble(), Math.round(m.x + 3), Math.round(m.y - MINI_ANCHOR_Y - m.lift - 9));
  }
  // símbolo do Chrome à esquerda da cabeça, enquanto o uso é recente (o navegador do app não ganha símbolo)
  const agoraNav = Date.now();
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo' || a.info.navegador?.tipo !== 'chrome' || !navegadorRecente(a.info.navegador, agoraNav)) continue;
    drawChrome(ctx, Math.round(a.x - 13), Math.round(headTop(a) - 3));
  }
  // pontinho azul de resposta não lida, no canto de cima à direita da cabeça (o "?" fica acima dele)
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo' || !unread.has(a.id)) continue;
    drawUnreadDot(ctx, Math.round(a.x + 5), Math.round(headTop(a) - 4), t);
  }

  // envelope: resposta da sala esperando na fila desta conversa; em cima da mesa dele (sem mesa, acima da cabeça)
  const env = envelopeSprite();
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo' || !((ponte[a.id]?.naFila ?? 0) > 0)) continue;
    // pulinho de 1 px a cada 2 s (parado no movimento reduzido)
    const bob = reduceMotion ? 0 : (t + a.x * 0.01) % 2 < 0.25 ? -1 : 0;
    if (a.desk) ctx.drawImage(env, a.desk.cx - 16, a.desk.top + 13 + bob);
    else ctx.drawImage(env, Math.round(a.x - 15), Math.round(headTop(a) - 2 + bob));
  }

  // selinho parado (movimento reduzido: no lugar do confete, do brilho e da fumaça)
  const agoraSelo = Date.now();
  for (const a of world.avatars.values()) {
    if (!a.selo) continue;
    if (a.selo.ate <= agoraSelo || a.mode === 'saindo') {
      a.selo = null;
      continue;
    }
    const img = seloSprite(a.selo.tipo);
    ctx.drawImage(img, Math.round(a.x - img.width / 2), Math.round(headTop(a) - 14 - img.height));
  }

  // o quadro de ponto, o quadrinho do Claude do dia e o telão têm luz própria: ficam legíveis de noite
  drawPonto(ctx, t);
  drawQuadrinho(ctx);
  if (layout.telao) {
    drawTelao(ctx, layout.telao, { plano, agora: Date.now() });
    if (sobreTelao || painelConsumo.aberto) {
      ctx.strokeStyle = P.paper;
      ctx.lineWidth = 1;
      ctx.strokeRect(layout.telao.x - 0.5, layout.telao.y - 0.5, layout.telao.w + 1, layout.telao.h + 1);
    }
  }

  // amplia para a tela e escreve as plaquinhas por cima, mais nítidas
  const s = layout.scale;
  sctx.imageSmoothingEnabled = false;
  sctx.fillStyle = P.wallDark;
  sctx.fillRect(0, 0, canvas.width, canvas.height);
  sctx.drawImage(worldCanvas, 0, 0, layout.W * s, layout.H * s);
  drawLabels(s);
  if (!online) drawOffline();
}

const UNREAD_BLUE = '#3b82f6';
const UNREAD_LIGHT = '#93c5fd';
const UNREAD_EDGE = '#0b1630';
/** Bolinha 7×7 de pixel com contorno escuro; pulsa um halo suave (parado com movimento reduzido). */
const DOT = ['..ooo..', '.obbbo.', 'obhbbbo', 'obbbbbo', 'obbbbbo', '.obbbo.', '..ooo..'];
/** Por quanto tempo o símbolo do navegador fica depois do último uso. */
const NAVEGADOR_RECENTE_MS = 10 * 60_000;
function navegadorRecente(n: SessionInfo['navegador'], agora: number): boolean {
  return !!n && !n.fechou && agora - n.em < NAVEGADOR_RECENTE_MS;
}
// o Chrome em 9x9: anel vermelho, amarelo e verde com o miolo azul
const CHROME = ['..rrrrr..', '.rrrrrrr.', 'grrwwwryy', 'ggwbbbwyy', 'ggwbbbwyy', 'ggwbbbwyy', 'gggwwwyyy', '.ggggyyy.', '..ggyyy..'];
const NAV_CORES: Record<string, string> = { r: '#db4437', y: '#f4b400', g: '#0f9d58', b: '#4285f4', w: '#ffffff' };
function drawChrome(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const mapa = CHROME;
  // contorno escuro de 1 px para ler em cima de qualquer chão
  ctx.fillStyle = 'rgba(13,10,16,0.85)';
  mapa.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) if (row[dx] !== '.') ctx.fillRect(x + dx - 1, y + dy - 1, 3, 3);
  });
  mapa.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const c = NAV_CORES[row[dx]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  });
}

function drawUnreadDot(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  if (!reduceMotion) {
    const k = 0.5 + 0.5 * Math.sin(t * 3);
    ctx.fillStyle = `rgba(59,130,246,${(0.15 + 0.45 * k).toFixed(3)})`;
    ctx.fillRect(x + 2, y - 1, 3, 1);
    ctx.fillRect(x + 2, y + 7, 3, 1);
    ctx.fillRect(x - 1, y + 2, 1, 3);
    ctx.fillRect(x + 7, y + 2, 1, 3);
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 6, y, 1, 1);
    ctx.fillRect(x, y + 6, 1, 1);
    ctx.fillRect(x + 6, y + 6, 1, 1);
  }
  const color = { o: UNREAD_EDGE, b: UNREAD_BLUE, h: UNREAD_LIGHT } as Record<string, string>;
  DOT.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const c = color[row[dx]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  });
}

/** O mesmo pontinho na plaquinha, em pixels de tela (L por ponto). */
function drawUnreadPip(x: number, y: number, L: number): void {
  sctx.fillStyle = UNREAD_EDGE;
  sctx.fillRect(x, y, 5 * L, 5 * L);
  sctx.fillStyle = UNREAD_BLUE;
  sctx.fillRect(x + L, y + L, 3 * L, 3 * L);
  sctx.fillStyle = UNREAD_LIGHT;
  sctx.fillRect(x + L, y + L, L, L);
}

/** O chapéu fora da cabeça: no ponteiro, caindo ou no chão (com sombrinha). */
function drawHat(ctx: CanvasRenderingContext2D, a: Avatar, t: number): void {
  const b = HAT_BOX[a.costume];
  const img = hatSprite(a.costume, reduceMotion ? 0 : Math.floor(t * 2));
  if (!b || !img) return;
  const h = a.hat;
  const p = h.drawAt();
  const air = h.phase === 'mao' || h.phase === 'caindo' ? Math.max(0, h.y - p.y) : 0;
  ctx.fillStyle = 'rgba(12,6,3,0.3)';
  ellipse(ctx, p.x, h.y, Math.max(2, (b.right - b.left) / 2 - air * 0.3), 1.5);
  const x = Math.round(p.x + b.left);
  const y = Math.round(p.y - b.down - b.up);
  ctx.drawImage(img, x, y);
  if (hover?.kind === 'hat' && hover.id === a.id && h.phase !== 'caindo') outline(ctx, img, x, y);
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y), rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

const outlineCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
function outline(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number): void {
  let o = outlineCache.get(img);
  if (!o) {
    o = document.createElement('canvas');
    o.width = img.width + 2;
    o.height = img.height + 2;
    const c = o.getContext('2d')!;
    for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) c.drawImage(img, dx, dy);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = P.paper;
    c.fillRect(0, 0, o.width, o.height);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(img, 1, 1);
    outlineCache.set(img, o);
  }
  ctx.drawImage(o, Math.round(x) - 1, Math.round(y) - 1);
}

function drawParticles(ctx: CanvasRenderingContext2D): void {
  for (const p of world.particles) {
    const k = 1 - p.life / p.max;
    switch (p.kind) {
      case 'codigo': {
        ctx.globalAlpha = k;
        const g = textSprite(p.glyph ?? ';', P.mint);
        ctx.drawImage(g, Math.round(p.x), Math.round(p.y) - 4, 5, 9);
        break;
      }
      case 'fumaca':
        ctx.globalAlpha = k * 0.9;
        ctx.fillStyle = P.paper;
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 3, 3);
        break;
      case 'vapor':
        ctx.globalAlpha = k * 0.6;
        ctx.fillStyle = P.white;
        ctx.fillRect(Math.round(p.x + Math.sin(p.life * 6)), Math.round(p.y), 1, 2);
        break;
      case 'bolha':
        ctx.globalAlpha = k;
        ctx.fillStyle = P.mint;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
        break;
      case 'z':
        ctx.globalAlpha = k;
        ctx.drawImage(textSprite('Z', P.paper), Math.round(p.x), Math.round(p.y));
        break;
      case 'coracao':
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.drawImage(heartSprite(), Math.round(p.x) - 3, Math.round(p.y) - 3);
        break;
      case 'xicara':
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.drawImage(cupSprite(), Math.round(p.x) - 4, Math.round(p.y) - 4);
        break;
      case 'confete':
        ctx.globalAlpha = Math.min(1, k * 3);
        ctx.fillStyle = p.cor ?? P.mustard;
        // gira: alterna entre deitado e em pé
        if (Math.floor(p.life * 10 + p.x) % 2) ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 1);
        else ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 2);
        break;
      case 'brilho': {
        if (p.life < 0) break;
        const s = p.life / p.max < 0.5 ? 1 : 0;
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.fillStyle = P.white;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
        ctx.fillStyle = '#f2c14e';
        ctx.fillRect(Math.round(p.x) - 1 - s, Math.round(p.y), 1 + s, 1);
        ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y), 1 + s, 1);
        ctx.fillRect(Math.round(p.x), Math.round(p.y) - 1 - s, 1, 1 + s);
        ctx.fillRect(Math.round(p.x), Math.round(p.y) + 1, 1, 1 + s);
        break;
      }
      case 'fumacaEscura':
        if (p.life < 0) break;
        ctx.globalAlpha = k * 0.85;
        ctx.fillStyle = p.life / p.max < 0.4 ? '#5d5a63' : '#8c8a92';
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, p.life / p.max < 0.5 ? 2 : 3, p.life / p.max < 0.5 ? 2 : 3);
        break;
      case 'nota':
        ctx.globalAlpha = k;
        ctx.fillStyle = P.paper;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 4);
        ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) + 3, 2, 2);
        ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y), 2, 1);
        break;
      case 'texto': {
        // "+1" / "CESTA!" subindo da lixeira, centrado no ponto
        ctx.globalAlpha = Math.min(1, k * 2.5);
        const g = textSprite(p.glyph ?? '+1', '#f2c14e', P.grayDark);
        ctx.drawImage(g, Math.round(p.x - g.width / 2), Math.round(p.y));
        break;
      }
    }
  }
  // poeirinha do pouso: grãos cinza e bege, maiores no começo
  for (const d of world.dust.items) {
    if (!d.alive) continue;
    const k = d.life / d.max;
    ctx.globalAlpha = 0.85 * (1 - k);
    ctx.fillStyle = d.tone ? DUST_BEIGE : DUST_GREY;
    const sz = k < 0.45 ? 2 : 1;
    ctx.fillRect(Math.round(d.x), Math.round(d.y) - sz, sz, sz);
  }
  ctx.globalAlpha = 1;
}
const DUST_GREY = '#a69d92';
const DUST_BEIGE = '#d8c4a0';

function drawClock(ctx: CanvasRenderingContext2D): void {
  const c = layout.clock;
  if (!c) return;
  const d = new Date();
  if (FORCED_HOUR !== null) d.setHours(FORCED_HOUR, 0);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ellipse(ctx, c.x + 1, c.y + 1, 7, 7);
  ctx.fillStyle = P.deskEdge;
  ellipse(ctx, c.x, c.y, 7, 7);
  ctx.fillStyle = P.paper;
  ellipse(ctx, c.x, c.y, 6, 6);
  const hand = (ang: number, len: number, col: string) => {
    ctx.fillStyle = col;
    for (let i = 0; i <= len; i++) ctx.fillRect(Math.round(c.x + Math.sin(ang) * i), Math.round(c.y - Math.cos(ang) * i), 1, 1);
  };
  hand(((d.getHours() % 12) + d.getMinutes() / 60) * (Math.PI / 6), 3, P.ink);
  hand(d.getMinutes() * (Math.PI / 30), 5, P.inkSoft);
}

/** Quadro de ponto na parede: quantos na lida, com dúvida e de folga. */
/** O estado que vale no quadro de ponto e na lista: parada à espera de tarefa em segundo plano está na lida. */
function estadoDoPonto(s: Pick<SessionInfo, 'state' | 'activity'>): SessionInfo['state'] {
  return s.state === 'PARADO' && s.activity?.kind === 'esperando' ? 'TRABALHANDO' : s.state;
}

/** Quadro de ponto na parede: quantos na lida, com dúvida e de folga. */
function drawPonto(ctx: CanvasRenderingContext2D, t: number): void {
  const b = layout.ponto;
  if (!b) return;
  drawMolduraQuadro(ctx, b);
  drawLadoPonto(ctx, b, t);
}

/** O quadrinho de moldura dourada: o retrato do Claude do dia (sem vencedor, a vaga). */
function drawQuadrinho(ctx: CanvasRenderingContext2D): void {
  const f = layout.frame;
  if (!f) return;
  drawQuadrinhoDoDia(ctx, f.x, f.y, rostoDoDia() ?? null, sobreQuadrinho || painelDia.aberto);
}

/** O Claude do dia: o vencedor, null (ninguém trabalhou ainda) ou undefined (sem números ainda). */
function rostoDoDia(): RostoDoDia | null | undefined {
  if (!numerosDia) return undefined;
  const c = criterioDoDia(new Date());
  const v = claudeDoDia(concorrentes(), c);
  return v ? { nome: v.nome, costume: v.costume, valor: valorNoQuadro(c, v.n), rotulo: c.rotulo } : null;
}

function drawLadoPonto(ctx: CanvasRenderingContext2D, b: { x: number; y: number; w: number; h: number }, t: number): void {
  const count = { TRABALHANDO: 0, DUVIDA: 0, PARADO: 0 };
  // esperando tarefa em segundo plano não é folga: conta como na lida
  for (const a of world.avatars.values()) if (a.mode !== 'saindo') count[estadoDoPonto(a.info)]++;
  drawTituloQuadro(ctx, b, 'PONTO');
  const rows: Array<[string, number, string]> = [
    ['NA LIDA', count.TRABALHANDO, STATE_COLOR.TRABALHANDO],
    ['DÚVIDA', count.DUVIDA, STATE_COLOR.DUVIDA],
    ['FOLGA', count.PARADO, STATE_COLOR.PARADO],
  ];
  rows.forEach(([word, n, col], i) => {
    const y = b.y + 11 + i * 9;
    if (i === 1 && n > 0 && (reduceMotion || Math.floor(t * 2) % 2 === 0)) {
      ctx.fillStyle = 'rgba(242,193,78,0.22)';
      ctx.fillRect(b.x + 3, y + 1, b.w - 6, 9);
    }
    ctx.fillStyle = col;
    ctx.fillRect(b.x + 5, y + 4, 3, 3);
    drawText(ctx, word, b.x + 10, y, n > 0 || i !== 1 ? P.paper : P.gray);
    const num = String(n);
    drawText(ctx, num, b.x + b.w - 5 - measure(num), y, col);
  });
}

// ---------------------------------------------------------------------------
// Plaquinhas de nome (na resolução da tela, sem se cobrirem)

let labelRects = new Map<string, Rect>();

function controlsRect(): Rect | null {
  const el = document.querySelector('.barra');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const c = canvas.getBoundingClientRect();
  return { x: (r.left - c.left) * dpr - 4, y: (r.top - c.top) * dpr - 4, w: r.width * dpr + 8, h: r.height * dpr + 8 };
}

function drawLabels(s: number): void {
  // cada ponto da fonte vira pelo menos 2 px de tela (em CSS): legível sem lupa
  const L = chipScale(s, dpr);
  const reqs: LabelReq[] = [];
  const text = new Map<string, string>();
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo') continue;
    const isHover = hover?.kind === 'avatar' && hover.id === a.id;
    const full = isHover || selected === a.id;
    const t = chipText({ title: a.info.title, ponteNome: a.info.ponteNome, apelido: config.sessions[a.id]?.label }, full).toUpperCase();
    text.set(a.id, t);
    const pc = ponte[a.id];
    const extra = (pc?.naFila ? (measure(`+${pc.naFila}`) + 4) * L : 0) + (unread.has(a.id) ? 6 * L : 0);
    const { w, h: chipH } = chipSize(measure(t), L, extra);
    const below = a.seated && a.desk ? a.desk.top + 36 : a.y + 3;
    const st = a.info.state;
    reqs.push({
      id: a.id,
      x: a.x * s,
      y: below * s,
      w,
      h: chipH,
      priority: (selected === a.id ? 100 : 0) + (isHover ? 50 : 0) + (st === 'DUVIDA' ? 20 : st === 'TRABALHANDO' ? 10 : 0) + a.y / 1000,
      force: full,
    });
  }
  // nenhuma plaquinha cobre a barra de controles nem o corpo de um claudinho (o próprio dono pode)
  const blocked: Rect[] = [];
  const bar = controlsRect();
  if (bar) blocked.push(bar);
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo') continue;
    const top = headTop(a);
    blocked.push({ x: (a.x - 9) * s, y: top * s, w: 18 * s, h: (a.y - top - (a.seated ? 3 : 0)) * s });
  }
  const placed = placeLabels(reqs, { w: canvas.width, h: canvas.height }, blocked, Math.max(2, L));
  labelRects = new Map();

  for (const r of reqs) {
    const rect = placed.get(r.id);
    const a = world.avatars.get(r.id)!;
    if (!rect) {
      // sem lugar: um pontinho da cor do estado no lugar da plaquinha (o nome aparece ao passar o mouse)
      sctx.fillStyle = P.ink;
      sctx.fillRect(Math.round(r.x - 2 * L), r.y, 4 * L, 4 * L);
      sctx.fillStyle = STATE_COLOR[a.info.state];
      sctx.fillRect(Math.round(r.x - L), r.y + L, 2 * L, 2 * L);
      if (unread.has(a.id)) drawUnreadPip(Math.round(r.x + 3 * L), r.y - L / 2, L);
      continue;
    }
    labelRects.set(r.id, rect);
    const doubt = a.info.state === 'DUVIDA';
    const { x, y, w, h } = rect;
    // fio ligando a plaquinha ao dono quando ela foi deslocada
    const ax = Math.round(a.x * s);
    if (Math.abs(y - r.y) > 2 || Math.abs(x + w / 2 - r.x) > w * 0.3) {
      sctx.fillStyle = 'rgba(243,236,221,0.55)';
      const top = Math.min(y, Math.round(a.y * s));
      const bottom = Math.max(y, Math.round(a.y * s));
      if (ax > x && ax < x + w) sctx.fillRect(ax, top, Math.max(1, L / 2), bottom - top);
    }
    // sombra dura, chip, faixa do estado
    sctx.fillStyle = 'rgba(0,0,0,0.45)';
    sctx.fillRect(x + L, y + L, w, h);
    sctx.fillStyle = doubt ? P.mustard : 'rgba(29,21,33,0.94)';
    sctx.fillRect(x, y, w, h);
    sctx.fillStyle = STATE_COLOR[a.info.state];
    sctx.fillRect(x, y, 2 * L, h);
    if (selected === r.id) {
      sctx.strokeStyle = P.paper;
      sctx.lineWidth = L;
      sctx.strokeRect(x - L / 2 - L, y - L / 2 - L, w + 3 * L, h + 3 * L);
    }
    const img = textSprite(text.get(r.id)!, doubt ? P.ink : P.paper);
    sctx.drawImage(img, x + 5 * L, y, img.width * L, img.height * L);

    const pc = ponte[a.id];
    let right = x + w;
    if (pc?.naFila) {
      const n = textSprite(`+${pc.naFila}`, P.ink);
      const nw = (n.width + 4) * L;
      sctx.fillStyle = P.mint;
      sctx.fillRect(x + w - nw - L, y + L, nw, h - 2 * L);
      sctx.drawImage(n, x + w - nw + L, y, n.width * L, n.height * L);
      right -= nw + L;
    }
    if (unread.has(a.id)) drawUnreadPip(right - 6 * L, y + Math.round((h - 5 * L) / 2), L);

    // nome do arquivo que acabou de abrir para editar
    if (a.flash && a.flash.until > Date.now() && a.mode === 'mesa' && !a.path.length) {
      const f = textSprite(fit(a.flash.text, 24), P.mint);
      const fw = (f.width + 6) * L;
      const fx = Math.max(2, Math.min(canvas.width - fw - 2, Math.round(a.x * s - fw / 2)));
      const fy = Math.round((headTop(a) - 16) * s - f.height * L);
      const fr = { x: fx, y: fy, w: fw, h: (f.height + 1) * L };
      if ([...labelRects.values()].some((o) => overlaps(o, fr))) continue;
      sctx.fillStyle = 'rgba(29,21,33,0.92)';
      sctx.fillRect(fx, fy, fw, (f.height + 1) * L);
      sctx.drawImage(f, fx + 3 * L, fy, f.width * L, f.height * L);
    }
  }
  for (const m of world.minis.values()) {
    if (!(hover?.kind === 'mini' && hover.id === m.key)) continue;
    const img = textSprite(`AGENTE: ${fit(m.sub.description, 30)}`.toUpperCase(), P.paper);
    const w = (img.width + 6) * L;
    const x = Math.max(2, Math.min(canvas.width - w - 2, Math.round(m.x * s - w / 2)));
    const y = Math.round((m.y + 2) * s);
    sctx.fillStyle = 'rgba(0,0,0,0.45)';
    sctx.fillRect(x + L, y + L, w, (img.height + 1) * L);
    sctx.fillStyle = P.black;
    sctx.fillRect(x, y, w, (img.height + 1) * L);
    sctx.drawImage(img, x + 3 * L, y, img.width * L, img.height * L);
  }
}

function drawOffline(): void {
  const img = textSprite('SEM CONEXÃO COM O SERVIDOR DA SALA', P.ink);
  const L = Math.max(Math.round(2 * dpr), Math.round(layout.scale / 2));
  const w = (img.width + 10) * L;
  const x = Math.round((canvas.width - w) / 2);
  sctx.fillStyle = 'rgba(0,0,0,0.45)';
  sctx.fillRect(x + L, 11 * L, w, (img.height + 4) * L);
  sctx.fillStyle = P.mustard;
  sctx.fillRect(x, 10 * L, w, (img.height + 4) * L);
  sctx.drawImage(img, x + 5 * L, 12 * L, img.width * L, img.height * L);
}

// ---------------------------------------------------------------------------
// Entrada

function devicePoint(ev: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) * dpr, y: (ev.clientY - r.top) * dpr };
}

function hitTest(dev: { x: number; y: number }): typeof hover {
  // plaquinhas: são o alvo maior (só um agente desenhado por cima delas ganha delas)
  let label: Hit = null;
  for (const [id, r] of labelRects) {
    if (dev.x >= r.x && dev.x <= r.x + r.w && dev.y >= r.y && dev.y <= r.y + r.h) {
      label = { kind: 'avatar', id };
      break;
    }
  }
  const boxes = caixasDosClaudinhos();
  // em cima do desenho do agente, é ele; na folga em volta dele, só se não estiver em cima do chefe nem da plaquinha
  const x = dev.x / layout.scale;
  const y = dev.y / layout.scale;
  const base = pickAt(x, y, [...world.minis.values()], boxes, label);
  if (base?.kind === 'mini' || (label && base === label)) return base;
  // o chapéu (na cabeça ou no chão) ganha do corpo: a área dele fica acima da cabeça, sem entrar no corpo
  const hat = hatAt(x, y);
  return hat ? { kind: 'hat', id: hat } : base;
}

/** O corpo e a cabeça de cada claudinho na sala (px do mundo), para saber quem está debaixo de um ponto. */
function caixasDosClaudinhos(): AvatarHit[] {
  const boxes: AvatarHit[] = [];
  for (const a of world.avatars.values()) {
    if (a.mode !== 'saindo') boxes.push({ id: a.id, x: a.x, y: a.y, top: headTop(a) - 2 });
  }
  return boxes;
}

/** De quem é o chapéu debaixo do ponteiro (px do mundo): na cabeça de alguém ou caído no chão. */
function hatAt(x: number, y: number): string | null {
  const heads: HatHit[] = [];
  for (const a of world.avatars.values()) {
    if (a.mode === 'saindo' || a.held || a.dropping) continue;
    if (a.wearingHat) heads.push({ id: a.id, x: a.x, top: headTop(a), costume: a.costume });
    else if (a.hat.onFloor && onFloorHat(a.costume, a.hat.x, a.hat.y, x, y)) return a.id;
  }
  return pickHat(x, y, heads);
}

// Clique abre o crachá (no agente secreto, o crachá na aba dele). Apertar e segurar (ou apertar e arrastar)
// pega o claudinho, ou o agente, no colo; soltar o põe no chão. Um ponteiro só: enquanto um está no colo, o
// outro não é pego. O arrasto é só enfeite: não mexe na sessão, no servidor nem na ponte.

/** Aperto em cima de um claudinho ou agente, ainda sem saber se é clique ou arrasto. */
let press: { g: PressGesture; kind: 'avatar' | 'mini' | 'hat' | 'gato' | 'bola'; id: string; pointerId: number; ox: number; oy: number } | null = null;
/** o gato ou a bolinha no ponteiro agora */
let heldBrinca: 'gato' | 'bola' | null = null;
/** quem está no colo agora */
let held: Avatar | MiniAgent | null = null;
/** dono do chapéu que está no ponteiro agora */
let heldHat: Avatar | null = null;
/** o último ponteiro apertado era de toque (o toque não abre o menu: segurar é pegar no colo) */
let lastPointerType = 'mouse';
/** o `click` que vem depois de soltar um arrasto não abre o crachá */
let swallowClick = false;
let lastPointer = { x: 0, y: 0 };

function worldPoint(ev: { clientX: number; clientY: number }): { x: number; y: number } {
  const d = devicePoint(ev);
  return { x: d.x / layout.scale, y: d.y / layout.scale };
}

/** Quem o aperto pegou, se ainda dá para levantar. */
function pressTarget(kind: 'avatar' | 'mini', id: string): Avatar | MiniAgent | null {
  if (kind === 'mini') {
    const m = world.minis.get(id);
    return m && !m.dying ? m : null;
  }
  const a = world.avatars.get(id);
  return a && a.mode !== 'saindo' ? a : null;
}

function startDrag(): void {
  if (!press) return;
  if (press.kind === 'hat') {
    startHatDrag();
    return;
  }
  if (press.kind === 'gato' || press.kind === 'bola') {
    startBrincaDrag();
    return;
  }
  const a = pressTarget(press.kind, press.id);
  if (!a) {
    press = null;
    return;
  }
  a.pickUp(world);
  held = a;
  hover = a instanceof MiniAgent ? { kind: 'mini', id: a.key } : { kind: 'avatar', id: a.id };
  canvas.style.cursor = 'grabbing';
  try {
    canvas.setPointerCapture(press.pointerId);
  } catch {
    /* o ponteiro já foi */
  }
  const w = worldPoint({ clientX: lastPointer.x, clientY: lastPointer.y });
  a.holdAt(world, w.x + press.ox, w.y + press.oy);
}

/**
 * Arrastar a partir do chapéu: tira da cabeça (ou pega do chão) e o chapéu segue o ponteiro. O dono fica
 * surpreso; ao soltar, o chapéu cai e ele vai buscar. Só enfeite: a fantasia salva não muda.
 */
function startHatDrag(): void {
  if (!press) return;
  const a = world.avatars.get(press.id);
  const b = a ? HAT_BOX[a.costume] : undefined;
  if (!a || !b || a.mode === 'saindo' || a.held || a.dropping) {
    press = null;
    return;
  }
  // o meio da aba desenhado agora (na cabeça ou no chão)
  const aba = a.hat.onFloor ? { x: a.hat.x, y: a.hat.y } : { x: a.x, y: headTop(a) + b.down };
  if (!a.hat.take(aba.x, aba.y + HAT_LIFT)) {
    press = null;
    return;
  }
  const w = worldPoint({ clientX: press.g.x0, clientY: press.g.y0 });
  press.ox = aba.x - w.x;
  press.oy = aba.y + HAT_LIFT - w.y;
  heldHat = a;
  hover = { kind: 'hat', id: a.id };
  canvas.style.cursor = 'grabbing';
  try {
    canvas.setPointerCapture(press.pointerId);
  } catch {
    /* o ponteiro já foi */
  }
  const now = worldPoint({ clientX: lastPointer.x, clientY: lastPointer.y });
  holdHatAt(a, now.x + press.ox, now.y + press.oy);
}

/** Pega o gato no colo (como um claudinho) ou a bolinha de papel na mão. */
function startBrincaDrag(): void {
  if (!press) return;
  const kind = press.kind as 'gato' | 'bola';
  if (kind === 'bola' && !brinca.bola) {
    press = null;
    return;
  }
  heldBrinca = kind;
  canvas.style.cursor = 'grabbing';
  try {
    canvas.setPointerCapture(press.pointerId);
  } catch {
    /* o ponteiro já foi */
  }
  const w = worldPoint({ clientX: lastPointer.x, clientY: lastPointer.y });
  if (kind === 'gato') {
    brinca.gato.pegar(world.calm);
    brinca.gato.segurarEm(layout, w.x + press.ox, w.y + press.oy);
  } else brinca.pegarBola(w.x, w.y, performance.now());
}

/** O gato ou a bolinha seguem o ponteiro. */
function holdBrincaAt(ev: { clientX: number; clientY: number; timeStamp: number }): void {
  if (!press) return;
  const w = worldPoint(ev);
  if (heldBrinca === 'gato') brinca.gato.segurarEm(layout, w.x + press.ox, w.y + press.oy);
  else {
    brinca.segurarBola(w.x, w.y, ev.timeStamp);
    // em cima da lixeira: ela acende (soltar ali é cesta)
    hoverBrinca = naCesta(layout, w.x, w.y) ? { kind: 'lixeira' } : null;
  }
}

/** Solta o gato (cai no chão livre mais perto) ou arremessa a bolinha. */
function endBrincaDrag(ev: PointerEvent | null, p: NonNullable<typeof press>): void {
  const kind = heldBrinca;
  heldBrinca = null;
  swallowClick = true;
  if (kind === 'gato') {
    const g = brinca.gato;
    if (g.soltar(layout, g.x, g.y, world.calm) && config.sound) thud(true);
  } else {
    const w = ev ? worldPoint(ev) : null;
    if (w && ev) brinca.segurarBola(w.x, w.y, ev.timeStamp);
    hoverBrinca = null;
    // soltou em cima da lixeira: cesta (no movimento reduzido só some; o aviso diz o que houve)
    if (w && naCesta(layout, w.x, w.y)) {
      brinca.encestar();
      if (world.calm) toast('Cesta! A bolinha voltou para a lixeira.');
    } else brinca.soltarBola();
  }
  try {
    canvas.releasePointerCapture(p.pointerId);
  } catch {
    /* já solto */
  }
  canvas.style.cursor = 'default';
}

/** O chapéu no ponteiro: o ponto do chão debaixo dele, sem sair da sala. */
function holdHatAt(a: Avatar, x: number, y: number): void {
  a.hat.hold(Math.min(Math.max(x, 6), layout.W - 6), Math.min(Math.max(y, layout.wallH + 4), layout.H - 4));
}

/** Segurou parado tempo bastante: levanta (conferido a cada quadro). */
function pollHold(now: number): void {
  if (press && !held && !heldHat && !heldBrinca && press.g.poll(now)) startDrag();
  // o dono do chapéu saiu da sala: o chapéu some com ele
  if (heldHat && !world.avatars.has(heldHat.id)) {
    heldHat = null;
    press = null;
    canvas.style.cursor = 'default';
  }
  // quem estava no colo saiu da sala (a ponte caiu) ou o subagente acabou: larga
  if (held instanceof Avatar && !world.avatars.has(held.id)) endPress(null);
  if (held instanceof MiniAgent && (held.dying || !world.minis.has(held.key))) endPress(null);
}

function endPress(ev: PointerEvent | null): void {
  if (!press) return;
  const p = press;
  press = null;
  if (heldBrinca && p.g.release() === 'drop') {
    endBrincaDrag(ev, p);
    return;
  }
  if (heldHat && p.g.release() === 'drop') {
    // solta o chapéu: cai no chão livre mais perto de onde estava
    const a = heldHat;
    heldHat = null;
    swallowClick = true;
    const from = a.hat.drawAt();
    if (a.mode !== 'saindo' && soltouSobreODono(from.x, from.y, a.id, caixasDosClaudinhos())) {
      // soltou em cima do dono: volta direto para a cabeça, e ele fica feliz
      a.hatReturned(world);
    } else {
      const at = clampDrop(layout, a.hat.x, a.hat.y);
      if (a.hat.drop(from.x, from.y, at.x, at.y, world.calm) === 'pousou') world.hatLanded(a);
    }
    try {
      canvas.releasePointerCapture(p.pointerId);
    } catch {
      /* já solto */
    }
    hover = ev ? hitTest(devicePoint(ev)) : null;
    canvas.style.cursor = hover ? 'pointer' : 'default';
    return;
  }
  if (p.g.release() !== 'drop' || !held) return;
  const a = held;
  held = null;
  swallowClick = true;
  const w = ev ? worldPoint(ev) : worldPoint({ clientX: lastPointer.x, clientY: lastPointer.y });
  const calmoAntes = a instanceof Avatar && !a.angry;
  a.drop(world, w.x + p.ox, w.y + p.oy);
  // ficou bravo agora (não só renovou): conta para o dia
  if (a instanceof Avatar && calmoAntes && a.angry) contarBravo(a.id);
  try {
    canvas.releasePointerCapture(p.pointerId);
  } catch {
    /* já solto */
  }
  hover = ev ? hitTest(devicePoint(ev)) : null;
  canvas.style.cursor = hover ? 'pointer' : 'default';
}

canvas.addEventListener('pointerdown', (ev) => {
  swallowClick = false;
  lastPointerType = ev.pointerType;
  if (!ev.isPrimary || ev.button !== 0 || press || held || heldHat || heldBrinca) return;
  if (menu.aberto) menu.fechar(false);
  // o gato e a bolinha ficam por cima de todo mundo: apertar neles pega (o clique rápido ronrona/nada)
  const bw = worldPoint(ev);
  const alvoB = brinca.alvoEm(bw.x, bw.y);
  if (alvoB?.kind === 'gato' || alvoB?.kind === 'bola') {
    lastPointer = { x: ev.clientX, y: ev.clientY };
    const at = alvoB.kind === 'gato' ? brinca.gato.desenhoEm : { x: bw.x, y: bw.y };
    press = { g: new PressGesture(ev.clientX, ev.clientY, ev.timeStamp), kind: alvoB.kind, id: alvoB.kind, pointerId: ev.pointerId, ox: at.x - bw.x, oy: at.y - bw.y };
    return;
  }
  const h = hitTest(devicePoint(ev));
  if (!h) return;
  if (h.kind === 'hat') {
    // arrastar a partir do chapéu tira o chapéu; o deslocamento é acertado quando o arrasto começa
    lastPointer = { x: ev.clientX, y: ev.clientY };
    press = { g: new PressGesture(ev.clientX, ev.clientY, ev.timeStamp), kind: 'hat', id: h.id, pointerId: ev.pointerId, ox: 0, oy: 0 };
    return;
  }
  const a = pressTarget(h.kind, h.id);
  if (!a) return;
  const w = worldPoint(ev);
  lastPointer = { x: ev.clientX, y: ev.clientY };
  press = { g: new PressGesture(ev.clientX, ev.clientY, ev.timeStamp), kind: h.kind, id: h.id, pointerId: ev.pointerId, ox: a.x - w.x, oy: a.y - w.y };
});
canvas.addEventListener('pointermove', (ev) => {
  if (press && ev.pointerId === press.pointerId) {
    lastPointer.x = ev.clientX;
    lastPointer.y = ev.clientY;
    if (!held && !heldHat && !heldBrinca && press.g.move(ev.clientX, ev.clientY, ev.timeStamp)) startDrag();
    if (heldBrinca) {
      holdBrincaAt(ev);
      return;
    }
    if (held) {
      const w = worldPoint(ev);
      held.holdAt(world, w.x + press.ox, w.y + press.oy);
      return;
    }
    if (heldHat && press) {
      const w = worldPoint(ev);
      holdHatAt(heldHat, w.x + press.ox, w.y + press.oy);
      return;
    }
  }
  if (held || heldHat || heldBrinca) return;
  const dev = devicePoint(ev);
  const bw = worldPoint(ev);
  const alvoB = brinca.alvoEm(bw.x, bw.y);
  hover = alvoB?.kind === 'gato' || alvoB?.kind === 'bola' ? null : hitTest(dev);
  hoverBrinca = hover ? null : alvoB;
  mostrarDica(hoverBrinca?.kind === 'mural' ? hoverBrinca.bilhete : null, ev);
  const telao = !hover && emCimaDoTelao(dev);
  if (telao !== sobreTelao) {
    sobreTelao = telao;
    // mouse mostra o painel flutuante; no toque, só o toque abre (fixo)
    if (telao && ev.pointerType === 'mouse') painelConsumo.flutuar(telaoNaTela()!);
    else if (!telao) painelConsumo.soltar();
  }
  const quadro = !hover && emCimaDoQuadrinho(dev);
  if (quadro !== sobreQuadrinho) {
    sobreQuadrinho = quadro;
    if (quadro && ev.pointerType === 'mouse') painelDia.flutuar(diaNaTela()!);
    else if (!quadro) painelDia.soltar();
  }
  canvas.style.cursor =
    hover?.kind === 'hat' || hoverBrinca?.kind === 'gato' || hoverBrinca?.kind === 'bola' ? 'grab' : hover || telao || quadro || hoverBrinca ? 'pointer' : 'default';
});
canvas.addEventListener('pointerup', (ev) => {
  if (press && ev.pointerId === press.pointerId) endPress(ev);
});
canvas.addEventListener('pointercancel', (ev) => {
  if (press && ev.pointerId === press.pointerId) endPress(ev);
});
canvas.addEventListener('pointerleave', () => {
  if (!held && !heldHat) hover = null;
  hoverBrinca = null;
  mostrarDica(null);
  if (sobreTelao) {
    sobreTelao = false;
    painelConsumo.soltar();
  }
  if (sobreQuadrinho) {
    sobreQuadrinho = false;
    painelDia.soltar();
  }
});
// segurar o dedo não abre o menu do navegador em cima de um claudinho; o botão direito abre o menu da sala
// (no toque, não: segurar o dedo é pegar no colo)
canvas.addEventListener('contextmenu', (ev) => {
  if (press || held || heldHat || heldBrinca) {
    ev.preventDefault();
    return;
  }
  const bw = worldPoint(ev);
  const alvoB = brinca.alvoEm(bw.x, bw.y);
  // o gato e a bolinha ficam por cima dos claudinhos; a lixeira, por baixo
  const h = alvoB?.kind === 'gato' || alvoB?.kind === 'bola' ? null : hitTest(devicePoint(ev));
  if (!h && (alvoB?.kind === 'gato' || alvoB?.kind === 'bola' || alvoB?.kind === 'lixeira')) {
    ev.preventDefault();
    if (lastPointerType === 'touch' || drawer.isOpen) return;
    abrirMenuBrincadeira(alvoB.kind, ev.clientX, ev.clientY);
    return;
  }
  if (!h) return;
  ev.preventDefault();
  if (lastPointerType === 'touch') return;
  openMenu(h, ev.clientX, ev.clientY);
});
canvas.addEventListener('click', (ev) => {
  if (swallowClick) {
    swallowClick = false;
    return;
  }
  const dev = devicePoint(ev);
  const bw = worldPoint(ev);
  const alvoB = brinca.alvoEm(bw.x, bw.y);
  const h = alvoB?.kind === 'gato' || alvoB?.kind === 'bola' ? null : hitTest(dev);
  if (!h && alvoB) {
    painelConsumo.fechar();
    painelDia.fechar();
    if (alvoB.kind === 'gato') ronronar();
    else if (alvoB.kind === 'lixeira') {
      if (!brinca.tirarDaLixeira()) toast('A bolinha de papel já está na sala.');
    } else if (alvoB.kind === 'mural') painelMural.abrir();
    return;
  }
  if (!h) {
    // toque ou clique no telão: o painel do consumo, fixo; fora dele, fecha
    if (emCimaDoTelao(dev)) painelConsumo.fixar(telaoNaTela());
    else painelConsumo.fechar();
    // e no quadrinho dourado da parede: o painel do Claude do dia
    if (emCimaDoQuadrinho(dev)) painelDia.fixar(diaNaTela());
    else painelDia.fechar();
    return;
  }
  painelConsumo.fechar();
  painelDia.fechar();
  // clique no chapéu (sem arrastar) abre o crachá do dono, como no corpo
  if (h.kind === 'avatar' || h.kind === 'hat') openSession(h.id, null);
  else {
    const m = world.minis.get(h.id);
    if (m) openSession(m.parentId, m.sub.toolUseId);
  }
});

// ---------------------------------------------------------------------------
// Menu do botão direito

/** Menu do gato, da bolinha ou da lixeira, em (x, y) px CSS da janela. */
function abrirMenuBrincadeira(kind: 'gato' | 'bola' | 'lixeira', x: number, y: number): void {
  if (kind === 'gato') {
    menu.abrir<'carinho'>('Gato da sala', [{ acao: 'carinho', rotulo: 'Fazer carinho' }], x, y, () => ronronar());
  } else if (kind === 'bola') {
    menu.abrir<AcaoBola>('Bolinha de papel', opcoesDaBola(), x, y, (acao) => (acao === 'lixeira' ? jogarBolaNaLixeira() : mandarGuardarBola()));
  } else {
    menu.abrir<AcaoLixeira>('Lixeira', opcoesDaLixeira(brinca.bolaFora), x, y, (acao) => {
      if (acao === 'guardar') mandarGuardarBola();
      else if (!brinca.tirarDaLixeira()) toast('A bolinha de papel já está na sala.');
    });
  }
}

function jogarBolaNaLixeira(): void {
  if (!brinca.jogarNaLixeira()) return;
  if (world.calm) toast('A bolinha voltou para a lixeira.');
}

/** O claudinho de folga mais perto vai guardar a bolinha; ninguém de folga, ela vai sozinha. */
function mandarGuardarBola(): void {
  const r = brinca.mandarGuardar();
  if (!r) return;
  if (!r.quem) {
    toast('Ninguém de folga para guardar: a bolinha foi jogada na lixeira.');
    return;
  }
  const s = sessions.find((x) => x.id === r.quem);
  const nome = s ? labelOf(s) : 'Um claudinho';
  toast(world.calm ? `${nome} guardou a bolinha na lixeira.` : `${nome} vai guardar a bolinha.`);
}

const menu = new MenuSala();

/** Abre o menu da sala para quem está em `h`, em (x, y) px CSS da janela. */
function openMenu(h: NonNullable<typeof hover>, x: number, y: number): void {
  if (drawer.isOpen) return;
  if (h.kind === 'mini') {
    const m = world.minis.get(h.id);
    if (!m || m.dying) return;
    menu.abrir<AcaoAgente>(`Agente: ${m.sub.description}`, opcoesDoAgente(m.angry), x, y, (acao) => {
      const mm = world.minis.get(h.id);
      if (!mm) return;
      if (acao === 'carinho') mm.pet(world);
      else if (acao === 'acordar') mm.shake(world);
      else openSession(mm.parentId, mm.sub.toolUseId);
    });
    return;
  }
  const a = world.avatars.get(h.id);
  const s = sessions.find((x) => x.id === h.id);
  if (!a || !s || a.mode === 'saindo') return;
  const demo = DEMO_N > 0 && s.id.startsWith('demo-');
  const opcoes = opcoesDoClaudinho({
    chapeu: a.wearingHat,
    bravo: a.angry,
    dormindo: a.sleepy,
    noSofa: a.onSofa,
    naMesa: a.atDesk,
    temMesa: !!a.desk,
    temSofa: layout.spots.some((p) => p.kind === 'sofa'),
    ocupado: a.busy,
    podeRenomear: !demo,
    podeTirar: !demo,
  });
  menu.abrir<AcaoClaudinho>(labelOf(s), opcoes, x, y, (acao) => menuAction(a.id, acao));
}

function menuAction(id: string, acao: AcaoClaudinho): void {
  const a = world.avatars.get(id);
  if (!a || a.mode === 'saindo') return;
  switch (acao) {
    case 'cracha':
      openSession(id, null);
      break;
    case 'apelido':
      openSession(id, null, 'apelido');
      break;
    case 'tirar':
      // nunca tira direto: abre o crachá já na confirmação que existe lá
      openSession(id, null, 'tirar');
      break;
    case 'chapeu': {
      const b = HAT_BOX[a.costume];
      if (b) a.tossHat(world, headTop(a) + b.down);
      break;
    }
    case 'carinho':
      a.pet(world);
      break;
    case 'cafe':
      // vai até a cafeteira da sala; sem cafeteira (ou ocupada), o café vem até ele
      if (!a.sendTo(world, 'cafe')) a.coffeeHere(world);
      break;
    case 'acordar':
      a.shake(world);
      break;
    case 'sofa':
      if (!a.sendTo(world, 'sofa')) toast('Não tem lugar livre no sofá agora.');
      break;
    case 'mesa':
      a.sendTo(world, 'mesa');
      break;
  }
}

// teclado: tecla Menu ou Shift+F10 com o mouse em cima de um claudinho abre o mesmo menu
document.addEventListener('keydown', (ev) => {
  if (!(ev.key === 'ContextMenu' || (ev.key === 'F10' && ev.shiftKey)) || menu.aberto || drawer.isOpen) return;
  // em cima do gato, da bolinha ou da lixeira: o menu deles
  const hb = hoverBrinca;
  if (!hover && (hb?.kind === 'gato' || hb?.kind === 'bola' || hb?.kind === 'lixeira')) {
    const at = hb.kind === 'gato' ? brinca.gato : hb.kind === 'bola' ? brinca.bola : lixeiraDe(layout).boca;
    if (!at) return;
    ev.preventDefault();
    const r = canvas.getBoundingClientRect();
    abrirMenuBrincadeira(hb.kind, r.left + (at.x * layout.scale) / dpr, r.top + ((at.y - 8) * layout.scale) / dpr);
    return;
  }
  if (!hover) return;
  const target = hover;
  const at = target.kind === 'mini' ? world.minis.get(target.id) : world.avatars.get(target.id);
  if (!at) return;
  ev.preventDefault();
  const r = canvas.getBoundingClientRect();
  openMenu(target, r.left + (at.x * layout.scale) / dpr, r.top + ((at.y - 8) * layout.scale) / dpr);
});

function openSession(id: string, subToolUseId: string | null, acao: 'apelido' | 'tirar' | null = null): void {
  const s = sessions.find((x) => x.id === id);
  if (!s) return;
  selected = id;
  // abrir o crachá é ver a resposta: o pontinho apaga na hora
  if (seen) {
    const next = markSeen(seen, s);
    if (next !== seen) {
      seen = next;
      if (!DEMO_N) saveSeen(next);
      unread.delete(id);
      updateTitle(visibleNow());
      syncKeyboardList();
    }
  }
  const sub = subToolUseId ? s.subagents.find((a) => a.toolUseId === subToolUseId) ?? null : null;
  drawer.open(s, labelOf(s), costumeOf(s), sub, acao);
  // abriu o crachá de quem acenava na porta: para de acenar e volta para a mesa
  atualizarRotina();
}

// teclado: a lista abre a gaveta do escolhido. Escuta change e input: alguns navegadores e
// automações só disparam um dos dois; depois de abrir a lista volta para o texto inicial.
const listaTeclado = document.getElementById('lista-teclado') as HTMLSelectElement;
function onPick(): void {
  const id = listaTeclado.value;
  if (!id) return;
  listaTeclado.value = '';
  openSession(id, null);
}
listaTeclado.addEventListener('change', onPick);
listaTeclado.addEventListener('input', onPick);

const STATE_WORD = { DUVIDA: 'com dúvida', TRABALHANDO: 'na lida', PARADO: 'de folga' } as const;
function syncKeyboardList(): void {
  const visible = visibleNow();
  // ordem do que pede atenção: dúvida, trabalhando, folga
  const order = { DUVIDA: 0, TRABALHANDO: 1, PARADO: 2 } as const;
  const sorted = [...visible].sort((a, b) => order[a.state] - order[b.state] || labelOf(a).localeCompare(labelOf(b), 'pt-BR'));
  const sig = JSON.stringify(sorted.map((s) => [s.id, labelOf(s), s.state, unread.has(s.id)]));
  if (listaTeclado.dataset.sig === sig) return;
  listaTeclado.dataset.sig = sig;
  const focused = document.activeElement === listaTeclado;
  listaTeclado.innerHTML = '';
  const first = document.createElement('option');
  first.value = '';
  first.textContent = visible.length ? `Abrir um claudinho… (${visible.length})` : 'Nenhum claudinho na sala';
  listaTeclado.appendChild(first);
  for (const s of sorted) {
    const o = document.createElement('option');
    o.value = s.id;
    // "● " marca resposta não lida (um <option> não aceita estilo próprio em todo navegador)
    o.textContent = `${unread.has(s.id) ? '● ' : ''}${labelOf(s)} · ${s.state === 'PARADO' && s.activity?.kind === 'esperando' ? 'esperando segundo plano' : STATE_WORD[s.state]}${unread.has(s.id) ? ' · resposta nova' : ''}`;
    listaTeclado.appendChild(o);
  }
  listaTeclado.value = '';
  if (focused) listaTeclado.focus();
}

document.getElementById('botao-ajustes')!.addEventListener('click', () => panel.open());
document.getElementById('botao-chamar')!.addEventListener('click', () => chamar.abrir());
document.getElementById('botao-dia')!.addEventListener('click', () => {
  if (painelDia.modo === 'fixo') painelDia.fechar();
  else painelDia.fixar(diaNaTela());
});
document.getElementById('botao-consumo')!.addEventListener('click', () => {
  if (painelConsumo.modo === 'fixo') painelConsumo.fechar();
  else painelConsumo.fixar(telaoNaTela());
});
const somBtn = document.getElementById('botao-som') as HTMLButtonElement;
function syncSound(): void {
  somBtn.setAttribute('aria-pressed', String(config.sound));
  const label = somBtn.querySelector('.rotulo-som');
  if (label) label.textContent = config.sound ? 'Som ligado' : 'Som desligado';
}
somBtn.addEventListener('click', () => {
  config = { ...config, sound: !config.sound };
  if (config.sound) plim();
  syncSound();
  panel.setConfig(config);
  api.saveConfig(config).catch(() => toast('Não salvei o ajuste de som.'));
});

let resizeTimer: number | null = null;
window.addEventListener('resize', () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(relayout, 120);
});

// ---------------------------------------------------------------------------
// Brincadeiras: gato, mural de recados, plantinha e foto

/** Clique (ou "Fazer carinho") no gato: ronrona, com coraçõezinhos fora do movimento reduzido. */
function ronronar(): void {
  const g = brinca.gato;
  if (!g.ronronar(world.calm).coracoes) return;
  const p = g.desenhoEm;
  for (let i = 0; i < 3; i++) {
    world.emit({ x: p.x - 4 + i * 4, y: p.y - 12 - g.lift + i * 2, vx: Math.random() * 4 - 2, vy: -10 - Math.random() * 3, life: 0, max: 1 + i * 0.15, kind: 'coracao' });
  }
}

/** O texto de um bilhete do mural, ao passar o mouse em cima dele. */
const dica = document.createElement('div');
dica.className = 'dica-bilhete';
dica.setAttribute('role', 'tooltip');
dica.hidden = true;
document.body.appendChild(dica);
function mostrarDica(b: BilheteSala | null, ev?: { clientX: number; clientY: number }): void {
  if (!b || !ev) {
    dica.hidden = true;
    return;
  }
  dica.textContent = dicaDoBilhete(b);
  dica.hidden = false;
  const r = dica.getBoundingClientRect();
  dica.style.left = `${Math.max(8, Math.min(window.innerWidth - r.width - 8, ev.clientX + 12))}px`;
  dica.style.top = `${Math.max(8, Math.min(window.innerHeight - r.height - 8, ev.clientY + 14))}px`;
}

const painelMural = new MuralPainel(document.getElementById('mural')!, {
  buscar: () => (DEMO_N ? Promise.resolve(brinca.bilhetes) : api.mural()),
  // na demonstração, o mural é só da página (não grava nada)
  pregar: (texto, cor) => (DEMO_N ? Promise.resolve({ id: crypto.randomUUID(), texto, cor, criadoEm: Date.now() }) : api.muralPregar(texto, cor)),
  tirar: async (id) => {
    if (!DEMO_N) await api.muralTirar(id);
  },
  // entregar: o mesmo envio do crachá (api.enviarResposta → /api/ponte/enviar, com as checagens dele);
  // depois o servidor confere a resposta na fila e marca o bilhete
  entregar: async (b, sessionId) => {
    const e = envioDoBilhete(b, sessionId, visibleNow());
    if (!e.ok) throw new Error(e.erro);
    if (DEMO_N) {
      const s = visibleNow().find((x) => x.id === sessionId)!;
      brinca.bilhetes = brinca.bilhetes.map((x) => (x.id === b.id ? { ...x, entregue: { sessionId, nome: labelOf(s), replyId: 'demo', em: Date.now() } } : x));
      return;
    }
    const r = await api.enviarResposta(e.sessionId, e.texto);
    await api.muralEntregue(b.id, e.sessionId, r.id);
  },
  conversas: () => visibleNow().map((s) => ({ id: s.id, nome: labelOf(s) })),
  mudou: (lista) => {
    brinca.bilhetes = lista;
  },
});
document.getElementById('botao-mural')?.addEventListener('click', () => painelMural.abrir());

/** A plantinha: estágio pelos commits de hoje e murcha sem ninguém trabalhando há 2 h, de dia. */
function atualizarPlanta(): void {
  const hoje = diaLocal(new Date());
  brinca.estagio = estagioDaPlanta(commitsDeHoje(numerosDia, hoje));
  const trabalhando = visibleNow().some((s) => s.state === 'TRABALHANDO');
  brinca.murcha = murcha(horaAgora().getHours(), Date.now(), ultimoTrabalho(numerosDia, hoje), trabalhando);
}

/** Foto da equipe: o canvas da sala numa polaroid com a data e a hora, baixada como PNG (nada sai do PC). */
async function tirarFoto(): Promise<void> {
  const agora = new Date();
  flash(reduceMotion);
  try {
    await baixarPng(montarPolaroid(canvas, agora), nomeDaFoto(agora));
    toast('Foto salva nos downloads do navegador.');
  } catch (err) {
    toast(`Não deu para tirar a foto: ${(err as Error).message}.`);
  }
}
document.getElementById('botao-foto')?.addEventListener('click', () => void tirarFoto());

// barra de controles: recolhida num botão no canto; abrir ou recolher muda o chão livre da sala
new BarraRecolhivel(document.querySelector('.barra') as HTMLElement, barraMudou);

// ---------------------------------------------------------------------------
// Início

function demoTick(): void {
  sessions = demoSessions(DEMO_N, Date.now());
  applySessions();
  syncKeyboardList();
}

async function start(): Promise<void> {
  try {
    config = await api.config();
    panel.setConfig(config);
  } catch {
    /* fica o padrão */
  }
  syncSound();
  relayout();
  connectEvents({
    sessions: (list) => {
      if (DEMO_N) return;
      gotSessions = true;
      sessions = list;
      applySessions();
      syncKeyboardList();
    },
    config: (cfg) => {
      config = cfg;
      panel.setConfig(cfg);
      syncSound();
      applySessions();
      syncKeyboardList();
    },
    ponte: (p) => {
      ponte = p;
      drawer.setPonteResumo(p);
    },
    ponteResposta: (id) => drawer.ponteMudou(id),
    nova: (e) => {
      chamar.novaMudou(e);
      // com o diálogo aberto ele mesmo mostra; fechado, um aviso
      if (e.resultado?.tipo === 'entrou' && e.resultado.em > novaAvisada) {
        novaAvisada = e.resultado.em;
        if (!chamar.aberto) toast(avisoEntrou(e.resultado.rotulo), 7000);
      }
    },
    online: (on) => {
      online = on;
      updateEmpty();
    },
    mural: (lista) => {
      if (DEMO_N) return;
      brinca.bilhetes = lista;
      painelMural.aplicar(lista);
    },
  });
  if (DEMO_N) brinca.bilhetes = demoBilhetes();
  else void painelMural.carregar();
  atualizarPlanta();
  setInterval(atualizarPlanta, 30_000);
  if (DEMO_N) {
    demoTick();
    setInterval(demoTick, 4000);
  }
  // estados que mudam só com o relógio (o servidor reenvia quando muda; isto só reavalia a janela)
  setInterval(applySessions, 30_000);
  // números de hoje (Claude do dia e conquistas)
  buscarDia();
  setInterval(buscarDia, 30_000);
  requestAnimationFrame(frame);
}

start();
