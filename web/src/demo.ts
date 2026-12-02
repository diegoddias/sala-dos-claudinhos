// Modo de demonstração e vitrine, só para conferir o visual sem depender das sessões reais.
//   ?demo=18   sala com 18 claudinhos inventados, mudando de estado sozinhos
//   ?hora=22   força a hora do dia (luz da manhã, da tarde, da noite)
//   ?vitrine   folha com todas as poses e fantasias, ampliada

import type { ActivityKind, ChatMessage, DiaResposta, SessionInfo, SessionState } from '../../shared/types.ts';
import { CONFETE, drawQuadrinhoDoDia, medalha, selo, MEDALHAS, type RostoDoDia } from './enfeites.ts';
import type { ConquistaId } from './dia.ts';
import type { PonteEstado } from './api.ts';
import { COSTUMES } from '../../shared/costume.ts';
import { claudinho, miniAgent, SPRITE_W, SPRITE_H, MINI_W, MINI_H, MINI_ANCHOR_X, ANCHOR_X, ANCHOR_Y, activityBubble, angerMark, angryBubble, cupSprite, doubtBubble, envelopeSprite, exclaimBubble, hatSprite, heartSprite, papoBubble, type Pose, type Squash } from './sprites.ts';
import { drawDesk, drawJanela, drawStars, type Desk } from './room.ts';
import { quemFala, type DayPhase } from './rotina.ts';
import { HAT_BOX } from './hat.ts';
import { drawText } from './font.ts';
import { P } from './palette.ts';
import type { Layout } from './room.ts';
import { balaoRonrona, spriteDoGato, type PoseGato } from './gato.ts';
import { desenharBola, desenharLixeira } from './bola.ts';
import { desenharPlanta, NOMES_DOS_ESTAGIOS, type Estagio } from './planta.ts';
import { desenharMural, MURAL_H, MURAL_W, type BilheteSala } from './mural.ts';
import { montarPolaroid } from './foto.ts';

const params = new URLSearchParams(location.search);
export const DEMO_N = Math.max(0, Math.min(30, Number(params.get('demo')) || 0));
const hora = params.get('hora');
export const FORCED_HOUR = hora !== null && /^\d{1,2}$/.test(hora) ? Number(hora) % 24 : null;
export const SHOWCASE = params.has('vitrine');
/** ?demo=N&semmedida: a demonstração sem medida do plano (telão com "SEM MEDIDA") */
const SEM_MEDIDA = params.has('semmedida');
/** ?demo=N&plano=85: força o uso da janela de 5 h (para ver as cores do telão) */
const PLANO = params.get('plano');

const TITLES = [
  'Pinpad: pagamento presencial', 'Atendimento WhatsApp', 'RPA de boletos', 'Portal do agente', 'Relatório da NIA',
  'Chamados do TI', 'Bot de vendas', 'Cupom de embarque', 'Estorno por passagem', 'Sala dos claudinhos',
  'Templates e Flows', 'Modo plantão', 'Consumo de IA', 'Reclame Aqui', 'Pix na maquininha', 'Logs no Loki',
  'Fila 50 por página', 'Níveis de acesso', 'Correção ortográfica', 'Transcrição de áudio', 'Push no celular',
  'Lentidão ao encerrar', 'Triagem sem perguntas', 'Nível auditor', 'Relatório por categoria', 'Agente do pinpad',
  'Migração da HML', 'Cielo: estorno parcial', 'TOP Passagens', 'Armazém local',
];
const KINDS: ActivityKind[] = ['editando', 'lendo', 'terminal', 'testes', 'commit', 'push', 'build', 'web', 'agentes', 'pensando'];
const CYCLE: SessionState[] = ['TRABALHANDO', 'TRABALHANDO', 'PARADO', 'DUVIDA', 'PARADO', 'TRABALHANDO'];

/** Quando o inventado terminou a última vez de trabalho (para o pontinho azul de não lida). */
function lastReply(i: number, turn: number): number | undefined {
  const st = (t: number) => CYCLE[(((i * 7 + t) % CYCLE.length) + CYCLE.length) % CYCLE.length];
  for (let t = turn; t > turn - CYCLE.length; t--) {
    if (st(t) !== 'TRABALHANDO' && st(t - 1) === 'TRABALHANDO') return t * 14000;
  }
  return undefined;
}

export function demoSessions(n: number, now: number): SessionInfo[] {
  const turn = Math.floor(now / 14000);
  return Array.from({ length: n }, (_, i) => {
    const state = CYCLE[(i * 7 + turn) % CYCLE.length];
    const kind = KINDS[(i * 3 + turn) % KINDS.length];
    const working = state === 'TRABALHANDO';
    const sleepy = state === 'PARADO' && i % 5 === 1;
    const subs = working && (i % 4 === 0 || kind === 'agentes') ? 1 + (i % 3) : 0;
    return {
      id: `demo-${i}`,
      projectSlug: `C--Projetos-demo-${i % 4}`,
      cwd: `C:\\Projetos\\demo-${i % 4}`,
      gitBranch: i % 2 ? 'hml' : `feature/demo-${i}`,
      title: TITLES[i % TITLES.length],
      titleSource: 'custom-title',
      state,
      stateReason: state === 'DUVIDA' ? 'perguntou se pode seguir' : working ? 'rodando ferramenta' : 'terminou a vez',
      lastActivity: now - (sleepy ? 3 * 3600_000 : working ? 5_000 : 4 * 60_000),
      subagents: Array.from({ length: subs }, (_, k) => ({
        toolUseId: `toolu_demo_${i}_${k}_${turn}`,
        description: ['Procurar o uso do token', 'Revisar o diff', 'Rodar a suíte', 'Ler o README'][k % 4],
        agentType: 'general-purpose',
        background: k % 2 === 1,
      })),
      archived: false,
      costume: COSTUMES[i % (COSTUMES.length - 1)],
      activity: working ? { kind, label: `${kind} algo`, detail: kind === 'editando' ? `web/src/arquivo-${i}.ts` : undefined } : state === 'PARADO' && i % 3 === 0 ? { kind: 'esperando', label: 'esperando um processo' } : undefined,
      filesTouched: [`web/src/arquivo-${i}.ts`, 'README.md'],
      ...(lastReply(i, turn) ? { ultimaRespostaEm: lastReply(i, turn) } : {}),
      ...(SEM_MEDIDA ? {} : { medida: demoMedida(i, now, subs) }),
      consumo: { hoje: 400_000 + ((i * 7_919_113) % 9_000_000), contexto: 20_000 + ((i * 37_013) % 180_000) },
    };
  });
}

/** Medida inventada: contexto de cada um e, só no primeiro, os limites do plano (são da conta). */
function demoMedida(i: number, now: number, subs: number): NonNullable<SessionInfo['medida']> {
  const total = i % 3 === 0 ? 1_000_000 : 200_000;
  const used = Math.round(total * (0.12 + ((i * 0.173) % 0.85)));
  const cinco = PLANO !== null && /^\d{1,3}$/.test(PLANO) ? Number(PLANO) : 63;
  const reset5 = new Date(now + 2 * 3600_000 + 17 * 60_000);
  reset5.setSeconds(0, 0);
  const seg = new Date(now);
  seg.setDate(seg.getDate() + (((8 - seg.getDay()) % 7) || 7));
  seg.setHours(9, 0, 0, 0);
  return {
    rateLimits:
      i === 0
        ? [
            { kind: 'five_hour', percentUsed: cinco, resetsAt: reset5.toISOString() },
            { kind: 'seven_day', percentUsed: 41, resetsAt: seg.toISOString() },
          ]
        : [],
    context: { used, total, pct: Math.round((used / total) * 100) },
    model: total === 1_000_000 ? 'claude-opus-5-5[1m]' : 'claude-sonnet-5-5',
    measuredAt: now - i * 1000,
    agentes: Array.from({ length: subs }, (_, k) => ({
      agentId: `demo-ag-${i}-${k}`,
      descricao: ['Procurar o uso do token', 'Revisar o diff', 'Rodar a suíte', 'Ler o README'][k % 4],
      tipo: 'general-purpose',
      used: 30_000 + k * 21_000,
      ...(k % 2 === 0 ? { total, pct: Math.round(((30_000 + k * 21_000) / total) * 100) } : { model: 'claude-haiku-5-5' }),
      measuredAt: now,
    })),
  };
}

/**
 * Conversa inventada para o crachá de um demo-N: fala, um punhado de ferramentas seguidas, um erro,
 * código. A cada 14 s entra uma mensagem nova, para ver a rolagem e a pílula "nova mensagem".
 */
const INICIO = Date.now();

export function demoConversa(id: string, now: number): ChatMessage[] {
  const i = Number(id.replace('demo-', '')) || 0;
  // horários fixos desde que a página abriu: a mesma conversa sai igual a cada leitura
  const t0 = INICIO - 40 * 60_000;
  const at = (min: number) => t0 + min * 60_000;
  const tool = (k: string, name: string, summary: string, min: number, extra: Partial<NonNullable<ChatMessage['tool']>> = {}): ChatMessage => ({
    id: `${id}-t${k}`,
    role: 'tool',
    ts: at(min),
    tool: { name, summary, pending: false, result: `$ ${summary}\nok`, ...extra },
  });
  const msgs: ChatMessage[] = [
    { id: `${id}-u1`, role: 'user', ts: at(0), text: `Na ${TITLES[i % TITLES.length]}, o botão de salvar some quando a tela fica estreita. Dá uma olhada?` },
    { id: `${id}-a1`, role: 'assistant', ts: at(1), text: 'Vou ler o componente e os estilos antes de mexer.' },
    tool('1', 'Read', 'web/src/ui/drawer.ts', 2),
    tool('2', 'Grep', 'linha-envio em web/src', 2),
    tool('3', 'Read', 'web/src/styles.css', 3),
    tool('4', 'Bash', 'npm test -- drawer', 4, { isError: true, result: ['FAIL test/drawer.test.ts', '  expected 1 to be 2'].join('\n') }),
    {
      id: `${id}-a2`,
      role: 'assistant',
      ts: at(6),
      text: [
        'Achei. A linha dos botões tem `flex-wrap: nowrap` e o **Enviar** fica fora da caixa quando a janela tem menos de 600 px.',
        '',
        '```css',
        '.linha-envio { display: flex; flex-wrap: wrap; }',
        '```',
        '',
        'Posso aplicar e rodar a suíte de novo?',
      ].join('\n'),
    },
    { id: `${id}-u2`, role: 'user', ts: at(9), text: 'Pode, e confere no celular também.' },
    tool('5', 'Edit', 'web/src/styles.css', 10),
    tool('6', 'Bash', 'npm test', 11),
    tool('7', 'Bash', 'npm run build', 12),
    { id: `${id}-n1`, role: 'notice', ts: at(13), text: 'A conversa foi compactada aqui.' },
    {
      id: `${id}-a3`,
      role: 'assistant',
      ts: at(14),
      text: [
        'Pronto. Os testes passaram e o build saiu limpo.',
        '',
        '- **Tela larga:** os botões numa linha só, o Enviar à direita;',
        '- **Tela estreita:** quebram para a linha de baixo, sem sumir.',
        '',
        'No celular a janela ocupa a largura toda. Quer que eu faça o commit?',
      ].join('\n'),
    },
  ];
  const turn = Math.floor(now / 14000) % 6;
  for (let k = 0; k < turn; k++) {
    msgs.push(
      k % 2
        ? { id: `${id}-x${k}`, role: 'assistant', ts: INICIO + k * 14000, text: `Mais um passo (${k + 1}): conferi o \`git diff\` e está só no CSS.` }
        : { id: `${id}-x${k}`, role: 'tool', ts: INICIO + k * 14000, tool: { name: 'Bash', summary: 'git diff --stat', pending: k === turn - 1, result: '1 file changed' } },
    );
  }
  return msgs;
}

/** Números de hoje inventados para a demonstração (o Claude do dia e as medalhas aparecem). */
export function demoDia(sessions: SessionInfo[]): DiaResposta {
  const d = new Date();
  const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return {
    dia,
    sessoes: sessions.map((s, i) => ({
      sessionId: s.id,
      ferramentas: (i * 37) % 140,
      arquivos: (i * 7) % 26,
      agentes: i % 7,
      ativoMs: ((i * 41) % 190) * 60_000,
      maiorSequenciaMs: ((i * 29) % 150) * 60_000,
      madrugador: i % 5 === 2,
      coruja: i % 4 === 3,
      primeiroEm: Date.now() - (i + 1) * 3_600_000,
      ultimoEm: Date.now() - i * 60_000,
      commits: i % 3,
      parcial: false,
    })),
  };
}

/** Bilhetes inventados para o mural (só na página; a demonstração não grava nada). */
export function demoBilhetes(): BilheteSala[] {
  const agora = Date.now();
  const textos = ['Revisar o PR do pinpad antes das 17h', 'Café acabou!', 'Lembrar: deploy da HML só depois do teste', 'Quem quebrou o build?', 'Parabéns pelo commit 100'];
  return textos.map((texto, i) => ({
    id: `00000000-0000-4000-8000-00000000000${i}`,
    texto,
    cor: i % 5,
    criadoEm: agora - (5 - i) * 600_000,
    ...(i === 2 ? { entregue: { sessionId: 'demo-1', nome: 'Pinpad', replyId: 'demo', em: agora - 120_000 } } : {}),
  }));
}

/** Ponte inventada: conectada, com respostas em cada situação. */
export function demoPonte(id: string, now: number): PonteEstado {
  const min = 60_000;
  return {
    conectada: true,
    ocupada: false,
    modelo: { atual: 'claude-opus-5-5', fixo: 'sonnet', esforcoFixo: 'high' },
    respostas: [
      { id: `${id}-r1`, text: 'Sabe quando o Claude termina de escrever? Preciso de algo que sinalize isso na sala, pode ser um pontinho.', status: 'entregue', createdAt: now - 58 * min, deliveredAt: now - 56 * min },
      { id: `${id}-r2`, text: 'Coloca para poder arrastar o agente secreto também.', status: 'entregue', createdAt: now - 40 * min, deliveredAt: now - 38 * min, como: 'no-meio', escolha: { modelo: 'sonnet', esforco: 'high', agente: 'Explore' } },
      { id: `${id}-r3`, text: 'Como adiciono a conversa nova na sala?', status: 'entregue', createdAt: now - 7 * min, deliveredAt: now - 6 * min, anexos: [
        { id: `${id}-a1`, nome: 'print.png', tamanho: 120_000, tipo: 'image/png', estado: 'lido', lidoEm: now - 5 * min, ferramenta: 'Read', produzidos: ['C:/repo/web/src/ui/drawer.ts', 'C:/repo/README.md'], expiraEm: now + 6.9 * 86_400_000 },
        { id: `${id}-a2`, nome: 'planilha.xlsx', tamanho: 48_000, tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', estado: 'nao-lido', produzidos: [], expiraEm: now + 6.9 * 86_400_000 },
        { id: `${id}-a3`, nome: 'reuniao.mp3', tamanho: 3_400_000, tipo: 'audio/mpeg', estado: 'entregue', produzidos: [], expiraEm: now + 1.2 * 86_400_000 },
      ] },
      { id: `${id}-r4`, text: 'Depois roda o build e me manda o print.', status: 'aguardando', createdAt: now - 2 * min },
      { id: `${id}-r5`, text: 'E confere no celular.', status: 'na-fila', createdAt: now - 30_000 },
    ],
  };
}

/** Folha com todas as poses, fantasias, o agente e os balões, ampliada. */
export function drawShowcase(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = P.floorA;
  ctx.fillRect(0, 0, W, H);
  const z = 4;
  const poses: Pose[] = ['stand', 'walk0', 'walk1', 'walk2', 'walk3', 'type0', 'wave0', 'stretch', 'back', 'sleep', 'mug', 'read'];
  const cell = (SPRITE_W + 2) * z;
  let x = 8;
  let y = 8;
  const put = (img: HTMLCanvasElement, label: string) => {
    if (x + cell > W) {
      x = 8;
      y += SPRITE_H * z + 22;
    }
    ctx.drawImage(img, x, y, img.width * z, img.height * z);
    drawText(ctx, label.toUpperCase(), x, y + SPRITE_H * z + 2, P.paper, 2);
    x += cell;
  };
  const blink = Math.floor(t * 1.5) % 4 === 0;
  for (const pose of poses) put(claudinho({ pose, facing: 0, blink, costume: 'nenhuma', tick: Math.floor(t * 2) }), pose);
  for (const sq of [1, -1] as Squash[]) put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, squash: sq }), sq > 0 ? 'achata' : 'estica');
  put(claudinho({ pose: 'stand', facing: 0, blink: true, costume: 'nenhuma', tick: 0 }), 'pisca');
  put(claudinho({ pose: Math.floor(t * 8) % 2 ? 'dangle1' : 'dangle0', facing: 0, blink: false, costume: 'nenhuma', tick: 0, surprised: true }), 'colo');
  put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, angry: true }), 'bravo');
  put(claudinho({ pose: Math.floor(t * 5) % 2 ? 'walk0' : 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, angry: true }), 'bate pe');
  put(claudinho({ pose: Math.floor(t * 8) % 2 ? 'dangle1' : 'dangle0', facing: 0, blink: false, costume: 'nenhuma', tick: 0, surprised: true, angry: true }), 'colo!');
  put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'agente', tick: 0, angry: true }), 'agente!');
  for (const c of COSTUMES) if (c !== 'nenhuma') put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: c, tick: 0 }), c.slice(0, 9));
  put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'agente', tick: 1 }), 'agente');
  // chapéu tirado: ele sem chapéu, surpreso, e o chapéu caído no chão ao lado; abaixado pegando; feliz de volta
  put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, surprised: true }), 'sem chap');
  for (const c of ['cartola', 'gorro'] as const) {
    const hat = hatSprite(c)!;
    const b = HAT_BOX[c];
    if (x + cell > W) {
      x = 8;
      y += SPRITE_H * z + 22;
    }
    // a aba no chão, na altura dos pés do claudinho
    ctx.drawImage(hat, x + (ANCHOR_X + b.left) * z, y + (ANCHOR_Y - b.up - b.down) * z, hat.width * z, hat.height * z);
    drawText(ctx, 'NO CHAO', x, y + SPRITE_H * z + 2, P.paper, 2);
    x += cell;
  }
  put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, squash: 1 }), 'pegando');
  put(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'cartola', tick: 0, happy: true }), 'feliz');
  put(claudinho({ pose: 'type0', facing: 0, blink: false, costume: 'maquininha', tick: 0 }), 'sentado');
  const mini = miniAgent(Math.floor(t * 10), 0);
  ctx.drawImage(mini, x, y + (SPRITE_H - MINI_H) * z, MINI_W * z, MINI_H * z);
  drawText(ctx, 'MINI', x, y + SPRITE_H * z + 2, P.paper, 2);
  x += cell;
  const aflito = miniAgent(Math.floor(t * 8), 0, 0, true);
  ctx.drawImage(aflito, x, y + (SPRITE_H - MINI_H) * z, MINI_W * z, MINI_H * z);
  drawText(ctx, 'MINI COLO', x, y + SPRITE_H * z + 2, P.paper, 2);
  x += cell;
  const brabo = miniAgent(Math.floor(t * 10), 0, 0, false, true);
  ctx.drawImage(brabo, x, y + (SPRITE_H - MINI_H) * z, MINI_W * z, MINI_H * z);
  ctx.drawImage(angerMark(Math.floor(t * 4)), x + (MINI_ANCHOR_X + 1) * z, y + (SPRITE_H - MINI_H - 7) * z, 11 * z, 11 * z);
  drawText(ctx, 'MINI BRAVO', x, y + SPRITE_H * z + 2, P.paper, 2);
  x += cell;
  const kinds = ['editando', 'lendo', 'terminal', 'testes', 'commit', 'push', 'build', 'web', 'esperando', 'agentes'];
  let bx = 8;
  const by = y + SPRITE_H * z + 30;
  for (const k of kinds) {
    ctx.drawImage(activityBubble(k, Math.floor(t * 2.5)), bx, by, 11 * z, 13 * z);
    bx += 12 * z;
  }
  ctx.drawImage(doubtBubble(), bx, by, 15 * z, 17 * z);
  bx += 16 * z;
  const curse = angryBubble();
  ctx.drawImage(curse, bx, by, curse.width * z, curse.height * z);
  bx += (curse.width + 1) * z;
  ctx.drawImage(angerMark(Math.floor(t * 4)), bx, by, 11 * z, 11 * z);
  bx += 12 * z;
  ctx.drawImage(exclaimBubble(), bx, by, 9 * z, 13 * z);
  bx += 10 * z;
  ctx.drawImage(heartSprite(), bx, by, 7 * z, 6 * z);
  bx += 8 * z;
  ctx.drawImage(cupSprite(), bx, by, 9 * z, 9 * z);
  // Claude do dia: o quadrinho dourado da parede (com vencedor, com apelido comprido e vago), as medalhas, o confete e a fumaça
  const qy = by + 17 * z;
  let qx = 8;
  const quadro = (rosto: RostoDoDia | null, rotulo: string) => {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 41;
    const cx = c.getContext('2d')!;
    cx.fillStyle = P.wall;
    cx.fillRect(0, 0, c.width, c.height);
    drawQuadrinhoDoDia(cx, 14, 6, rosto);
    ctx.drawImage(c, qx, qy, c.width * z, c.height * z);
    drawText(ctx, rotulo, qx, qy + (c.height + 1) * z, P.paper, 2);
    qx += (c.width + 4) * z;
  };
  quadro({ nome: 'Pinpad', costume: 'cartola', valor: '2H05', rotulo: 'NA LIDA' }, 'DO DIA');
  quadro({ nome: 'Atendimento WhatsApp', costume: 'headset', valor: '137', rotulo: 'FERRAMENTAS' }, 'NOME LONGO');
  quadro(null, 'VAGA');
  let mx = qx;
  for (const id of Object.keys(MEDALHAS) as ConquistaId[]) {
    const m = medalha(id);
    ctx.drawImage(m, mx, qy, m.width * z, m.height * z);
    mx += (m.width + 2) * z;
  }
  drawText(ctx, 'MEDALHAS', qx, qy + 12 * z, P.paper, 2);
  // confete caindo em volta de um claudinho pulando, e fumaça saindo de um notebook
  const cy = qy + 26 * z;
  const ph = (t % 1.6) / 1.6;
  const hop = Math.round(Math.sin(Math.min(1, ph * 2) * Math.PI) * 6);
  const feliz = claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, happy: true });
  ctx.drawImage(feliz, qx, cy - hop * z, SPRITE_W * z, SPRITE_H * z);
  for (let i = 0; i < 18; i++) {
    const ang = -Math.PI / 2 + ((i / 18) - 0.5) * 2.2;
    const v = 30 + ((i * 13) % 30);
    const px = ANCHOR_X + Math.cos(ang) * v * ph * 1.4;
    const py = 10 + Math.sin(ang) * v * ph * 1.4 + 35 * ph * ph * 1.4;
    ctx.fillStyle = CONFETE[i % CONFETE.length];
    ctx.fillRect(qx + Math.round(px) * z, cy + Math.round(py) * z, (i + Math.floor(t * 10)) % 2 ? 2 * z : z, (i + Math.floor(t * 10)) % 2 ? z : 2 * z);
  }
  drawText(ctx, 'CONFETE', qx, cy + SPRITE_H * z + 2, P.paper, 2);
  const fx = qx + (SPRITE_W + 10) * z;
  ctx.fillStyle = P.laptop;
  ctx.fillRect(fx, cy + 20 * z, 12 * z, 5 * z);
  ctx.fillStyle = P.laptopHi;
  ctx.fillRect(fx + z, cy + 21 * z, 10 * z, 3 * z);
  for (let i = 0; i < 6; i++) {
    const k = ((t * 0.8 + i / 6) % 1);
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = k < 0.4 ? '#5d5a63' : '#8c8a92';
    const sz = k < 0.5 ? 2 : 3;
    ctx.fillRect(fx + (5 + Math.round(Math.sin(i * 2 + t) * 2)) * z, cy + Math.round(19 - k * 18) * z, sz * z, sz * z);
  }
  ctx.globalAlpha = 1;
  drawText(ctx, 'FUMACA', fx, cy + SPRITE_H * z + 2, P.paper, 2);
  const sf = selo('festa');
  const se = selo('erro');
  const sx = fx + 22 * z;
  ctx.drawImage(sf, sx, cy + 6 * z, sf.width * z, sf.height * z);
  ctx.drawImage(se, sx + (sf.width + 3) * z, cy + 8 * z, se.width * z, se.height * z);
  drawText(ctx, 'SELOS', sx, cy + SPRITE_H * z + 2, P.paper, 2);
  const yb = drawRotina(ctx, W, cy + (SPRITE_H + 12) * z, t);
  drawBrincadeiras(ctx, W, yb, t);
}

/**
 * A sala reagindo ao trabalho: a janela em 4 horas do dia, a pilhinha de papel da mesa, pijama, o envelope, o aceno na porta e a conversa do fim do expediente.
 */
function drawRotina(ctx: CanvasRenderingContext2D, W: number, y0: number, t: number): number {
  const z = 3;
  let x = 8;
  let y = y0;
  const put = (c: HTMLCanvasElement, label: string) => {
    if (x + c.width * z > W) {
      x = 8;
      y += 52 * z;
    }
    ctx.drawImage(c, x, y, c.width * z, c.height * z);
    drawText(ctx, label.toUpperCase(), x, y + c.height * z + 2, P.paper, 2);
    x += (c.width + 6) * z;
  };
  const tela = (w: number, h: number, fn: (c: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d')!;
    cx.imageSmoothingEnabled = false;
    fn(cx);
    return c;
  };
  // janela: manhã, tarde, pôr do sol e noite (com as estrelas piscando)
  const horas: Array<[DayPhase, string]> = [['manha', '9H'], ['tarde', '14H'], ['pordosol', '18H'], ['noite', '22H']];
  for (const [fase, rotulo] of horas) {
    put(tela(72, 42, (c) => {
      c.fillStyle = P.wall;
      c.fillRect(0, 0, 72, 42);
      const w = { x: 6, y: 6, w: 60, h: 30 };
      drawJanela(c, w, fase);
      drawStars(c, w, fase, t, false);
    }), rotulo);
  }
  // mesa sem papel, com a pilhinha pequena (1+ arquivo) e com a pilhinha maior (10+)
  const desk: Desk = { index: 0, cx: 24, top: 4, seat: { x: 24, y: 20 }, front: { x: 24, y: 40 }, baseline: 40, decor: 0 };
  ['0', '1+', '10+'].forEach((rot, n) => {
    put(tela(50, 42, (c) => {
      c.fillStyle = P.floorA;
      c.fillRect(0, 0, 50, 42);
      drawDesk(c, desk, false, false, t, false, n);
    }), `MESA ${rot}`);
  });
  // pijama
  const claud = (o: Partial<Parameters<typeof claudinho>[0]>, bubble?: HTMLCanvasElement) =>
    tela(SPRITE_W + 10, SPRITE_H + 12, (c) => {
      c.drawImage(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'nenhuma', tick: 0, ...o }), 0, 12);
      if (bubble) c.drawImage(bubble, 20, 0);
    });
  put(claud({ costume: 'pijama' }), 'PIJAMA');
  put(claud({ costume: 'pijama', pose: 'sleep' }), 'PIJAMA ZZ');
  // envelope em cima da mesa e acima da cabeça
  put(tela(50, 42, (c) => {
    c.fillStyle = P.floorA;
    c.fillRect(0, 0, 50, 42);
    drawDesk(c, desk, false, false, t, false, 0);
    c.drawImage(envelopeSprite(), desk.cx - 16, desk.top + 13 - ((t % 2) < 0.25 ? 1 : 0));
  }), 'ENVELOPE');
  // aceno na porta: dúvida esquecida
  put(tela(44, 46, (c) => {
    c.fillStyle = P.wall;
    c.fillRect(0, 0, 44, 30);
    c.fillStyle = P.floorA;
    c.fillRect(0, 30, 44, 16);
    c.fillStyle = P.deskEdge;
    c.fillRect(20, 0, 24, 30);
    c.fillStyle = '#8a5a36';
    c.fillRect(22, 2, 20, 28);
    c.fillStyle = P.mustard;
    c.fillRect(37, 14, 2, 2);
    c.drawImage(claudinho({ pose: Math.floor(t * 4) % 2 ? 'wave0' : 'wave1', facing: 0, blink: false, costume: 'nenhuma', tick: 0 }), 0, 16);
    c.drawImage(doubtBubble(), 7, 0);
  }), 'ACENO');
  // fim do expediente: dois no sofá, as reticências alternando
  put(tela(64, 44, (c) => {
    c.fillStyle = P.sofaDark;
    c.fillRect(2, 26, 60, 12);
    c.fillStyle = P.sofa;
    c.fillRect(4, 28, 56, 6);
    const fala = quemFala(t, 2);
    for (let i = 0; i < 2; i++) {
      c.drawImage(claudinho({ pose: 'sit', facing: i ? -1 : 1, blink: false, costume: i ? 'boina' : 'nenhuma', tick: 0 }), 4 + i * 26, 14);
      if (fala === i) c.drawImage(papoBubble(), 18 + i * 26, 6);
    }
  }), 'EXPEDIENTE');
  return y + 52 * z + 8;
}

/**
 * As brincadeiras: o gato em todas as poses (e ronronando), a bolinha de papel e a lixeira, a plantinha nos 4
 * estágios e murcha, o mural com bilhetes (um entregue) e a moldura da foto.
 */
function drawBrincadeiras(ctx: CanvasRenderingContext2D, W: number, y0: number, t: number): void {
  const z = 3;
  let x = 8;
  let y = y0;
  const put = (c: HTMLCanvasElement, label: string, zz = z) => {
    if (x + c.width * zz > W) {
      x = 8;
      y += 52 * z;
    }
    ctx.drawImage(c, x, y, c.width * zz, c.height * zz);
    drawText(ctx, label.toUpperCase(), x, y + c.height * zz + 2, P.paper, 2);
    x += Math.max(c.width * zz, label.length * 12) + 4 * z;
  };
  const tela = (w: number, h: number, fn: (c: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d')!;
    cx.imageSmoothingEnabled = false;
    fn(cx);
    return c;
  };
  const chao = (c: CanvasRenderingContext2D, w: number, h: number) => {
    c.fillStyle = P.floorA;
    c.fillRect(0, 0, w, h);
  };
  // gato: todas as poses, para os dois lados, e ronronando
  const poses: PoseGato[] = ['anda0', 'anda1', 'sentado', 'deitado', 'dorme', 'colo', 'arrepiado'];
  for (const pose of poses) {
    put(tela(20, 16, (c) => {
      chao(c, 20, 16);
      c.drawImage(spriteDoGato(pose, 1), 2, 15 - spriteDoGato(pose, 1).height);
    }), pose, 5);
  }
  put(tela(20, 16, (c) => {
    chao(c, 20, 16);
    c.drawImage(spriteDoGato(Math.floor(t * 8) % 2 ? 'anda0' : 'anda1', -1), 2, 15 - spriteDoGato('anda0', -1).height);
  }), 'volta', 5);
  put(tela(26, 24, (c) => {
    chao(c, 26, 24);
    const s = spriteDoGato('sentado', 1);
    c.drawImage(s, 3, 22 - s.height);
    c.drawImage(balaoRonrona(), 10, 0);
  }), 'ronrona', 4);
  // bolinha quicando ao lado da lixeira
  put(tela(40, 30, (c) => {
    c.fillStyle = P.wall;
    c.fillRect(0, 0, 40, 16);
    chao(c, 40, 30);
    c.fillStyle = P.wall;
    c.fillRect(0, 0, 40, 16);
    desenharLixeira(c, { door: { x: 37, y: 21 }, wallH: 16 } as unknown as Layout);
    const ph = (t % 1.2) / 1.2;
    desenharBola(c, { x: 28, y: 26, z: Math.round(Math.sin(ph * Math.PI) * 14), vx: 0, vy: 0, vz: 0, parada: 0 });
  }), 'bola');
  // plantinha: broto, muda, planta, florida e murcha
  ([0, 1, 2, 3] as Estagio[]).forEach((e) => put(tela(22, 34, (c) => {
    chao(c, 22, 34);
    desenharPlanta(c, 2, 5, e, false);
  }), NOMES_DOS_ESTAGIOS[e]));
  put(tela(22, 34, (c) => {
    chao(c, 22, 34);
    desenharPlanta(c, 2, 5, 2, true);
  }), 'murcha');
  // mural com bilhetes (o do meio entregue, de alfinete verde)
  put(tela(42, 32, (c) => {
    c.fillStyle = P.wall;
    c.fillRect(0, 0, 42, 32);
    desenharMural(c, { x: 4, y: 4, w: MURAL_W, h: MURAL_H, noQuadroBranco: false }, demoBilhetes(), null);
  }), 'mural');
  // moldura da foto: uma salinha de mentira na polaroid
  const foto = tela(80, 50, (c) => {
    c.fillStyle = P.wall;
    c.fillRect(0, 0, 80, 20);
    chao(c, 80, 50);
    c.fillStyle = P.wall;
    c.fillRect(0, 0, 80, 20);
    c.drawImage(claudinho({ pose: 'stand', facing: 0, blink: false, costume: 'cartola', tick: 0, happy: true }), 10, 18);
    c.drawImage(claudinho({ pose: 'wave0', facing: 0, blink: false, costume: 'nenhuma', tick: 0 }), 40, 18);
    c.drawImage(spriteDoGato('sentado', -1), 64, 36);
  });
  put(montarPolaroid(foto, new Date(2026, 11, 1, 16, 20)), 'foto', 2);
}
