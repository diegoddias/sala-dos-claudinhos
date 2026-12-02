// Modelo, esforço e agente da caixa de resposta, e o que aconteceu com cada anexo enviado.
// Funções puras (sem DOM), testadas em test/escolha-web.test.ts.

import { esc } from './markdown.ts';
import { dicaDe } from '../../../shared/anexos-tipos.ts';

export type ModeloSala = 'padrao' | 'opus' | 'sonnet' | 'haiku' | 'fable';
export type EsforcoSala = '' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const MODELOS: ReadonlyArray<{ value: ModeloSala; label: string }> = [
  { value: 'padrao', label: 'padrão' },
  { value: 'opus', label: 'Opus' },
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'haiku', label: 'Haiku' },
  { value: 'fable', label: 'Fable' },
];

export const ESFORCOS: ReadonlyArray<{ value: EsforcoSala; label: string }> = [
  { value: '', label: 'padrão' },
  { value: 'low', label: 'baixo' },
  { value: 'medium', label: 'médio' },
  { value: 'high', label: 'alto' },
  { value: 'xhigh', label: 'muito alto' },
  { value: 'max', label: 'máximo' },
];

export interface EscolhaSala {
  modelo: ModeloSala;
  esforco: EsforcoSala;
  fixar: boolean;
  /** '' = o Claude da conversa */
  agente: string;
}

export const ESCOLHA_PADRAO: EscolhaSala = { modelo: 'padrao', esforco: '', fixar: false, agente: '' };

/** O que vai no corpo de /api/ponte/enviar (undefined: nada escolhido). */
export function escolhaParaEnvio(e: EscolhaSala): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  if (e.fixar) {
    out.fixar = true;
    out.modelo = e.modelo;
  } else if (e.modelo !== 'padrao') out.modelo = e.modelo;
  if (e.esforco) out.esforco = e.esforco;
  if (e.agente) out.agente = e.agente;
  return Object.keys(out).length ? out : undefined;
}

/** "claude-opus-5-5" → "Opus 5.5"; "claude-haiku-4-5-20251001" → "Haiku 4.5"; o resto fica como veio. */
export function nomeDoModelo(id: string | undefined): string {
  if (!id) return '';
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[1m\])?$/i.exec(id);
  if (m) return `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}${m[4] ? ' 1M' : ''}`;
  const alias = MODELOS.find((x) => x.value === id);
  return alias ? alias.label : id;
}

export interface ModeloDaSessao {
  atual?: string;
  fixo?: string;
  esforcoFixo?: string;
}

/** A linha "Agora: Opus 5.5 · fixado: Sonnet, alto". */
export function linhaModelo(doTranscript: string | undefined, m: ModeloDaSessao | undefined): string {
  const atual = nomeDoModelo(doTranscript) || nomeDoModelo(m?.atual);
  const partes: string[] = [];
  if (atual) partes.push(`Agora: ${atual}`);
  if (m?.fixo || m?.esforcoFixo) {
    const esf = ESFORCOS.find((x) => x.value === m.esforcoFixo)?.label;
    partes.push(`fixado: ${[m.fixo ? nomeDoModelo(m.fixo) : '', esf ?? ''].filter(Boolean).join(', ')}`);
  }
  return partes.join(' · ');
}

/** Os chips de uma resposta enviada com escolha: "Haiku", "esforço alto", "fixou", "agente Explore". */
export function chipsDaEscolha(e: { modelo?: string; esforco?: string; fixar?: boolean; agente?: string } | undefined): string[] {
  if (!e) return [];
  const out: string[] = [];
  if (e.fixar) out.push(e.modelo === 'padrao' && !e.esforco ? 'soltou o modelo fixado' : `fixou ${nomeDoModelo(e.modelo) || ''}`.trim());
  else if (e.modelo) out.push(nomeDoModelo(e.modelo));
  if (e.esforco) out.push(`esforço ${ESFORCOS.find((x) => x.value === e.esforco)?.label ?? e.esforco}`);
  if (e.agente) out.push(`agente ${e.agente}`);
  return out;
}

// ---- ciclo dos anexos ----

export type EstadoAnexo = 'enviado' | 'entregue' | 'lido' | 'nao-lido';

export interface AnexoVisto {
  id: string;
  nome: string;
  tamanho: number;
  tipo: string;
  estado?: EstadoAnexo;
  lidoEm?: number;
  ferramenta?: string;
  produzidos?: string[];
  expiraEm?: number;
  apagado?: boolean;
}

const hora = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function rotuloCiclo(a: AnexoVisto): { texto: string; classe: string } {
  switch (a.estado) {
    case 'lido':
      return { texto: `lido pelo Claude${a.lidoEm ? ` às ${hora(a.lidoEm)}` : ''}${a.ferramenta ? ` (${a.ferramenta})` : ''}`, classe: 'lido' };
    case 'nao-lido':
      return { texto: 'não lido', classe: 'nao-lido' };
    case 'entregue':
      return { texto: 'entregue', classe: 'entregue' };
    default:
      return { texto: 'enviado', classe: 'enviado' };
  }
}

/** "expira em 6 dias", "expira hoje", "apagado". */
export function rotuloExpira(a: AnexoVisto, agora = Date.now()): string {
  if (a.apagado) return 'apagado';
  if (!a.expiraEm) return '';
  const dias = Math.ceil((a.expiraEm - agora) / 86_400_000);
  if (dias <= 0) return 'apagado';
  if (dias === 1) return 'expira em 1 dia';
  return `expira em ${dias} dias`;
}

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** HTML de cada anexo de uma resposta enviada (o botão abre ou baixa; o drawer liga os cliques). */
export function anexosHtml(anexos: readonly AnexoVisto[], agora = Date.now()): string {
  return `<ul class="anexos-ciclo">${anexos
    .map((a) => {
      const c = rotuloCiclo(a);
      const exp = rotuloExpira(a, agora);
      const dica = dicaDe(a.nome);
      const chips = (a.produzidos ?? [])
        .map((p) => `<span class="produzido" title="${esc(p)}">✎ ${esc(base(p))}</span>`)
        .join('');
      const abrir = a.apagado
        ? `<span class="nome-anexo">${esc(a.nome)}</span>`
        : `<button type="button" class="abrir-anexo" data-anexo="${esc(a.id)}" data-nome="${esc(a.nome)}" title="${esc(dica ?? 'abrir')}">${esc(a.nome)}</button>`;
      return `<li class="ciclo ${c.classe}">${abrir}<span class="st-anexo">${esc(c.texto)}</span>${exp ? `<span class="expira">${esc(exp)}</span>` : ''}${
        chips ? `<span class="produzidos" aria-label="Arquivos que o Claude escreveu">${chips}</span>` : ''
      }</li>`;
    })
    .join('')}</ul>`;
}

/** Abre na própria página (imagem raster) ou baixa (todo o resto). Igual à regra do servidor. */
export function abreNaPagina(nome: string): boolean {
  return /\.(png|jpe?g|webp|gif|bmp)$/i.test(nome);
}
