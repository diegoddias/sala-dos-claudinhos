// Seletor de comandos e skills da caixa de resposta. Escolher um põe "/nome " no começo da caixa;
// a ponte roda a resposta como comando da sessão (o mod usa $.command.run).

import { esc } from './markdown.ts';

export interface ComandoSala {
  name: string;
  description: string;
  source: string;
}

/** Filtra por nome ou descrição, sem diferenciar maiúsculas nem acentos; nome que começa com o termo vem antes. */
export function filtrar(list: readonly ComandoSala[], termo: string): ComandoSala[] {
  const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const t = fold(termo.trim().replace(/^\//, ''));
  if (!t) return [...list];
  const hits = list.filter((c) => fold(c.name).includes(t) || fold(c.description).includes(t));
  return hits.sort((a, b) => Number(!fold(a.name).startsWith(t)) - Number(!fold(b.name).startsWith(t)));
}

/** Põe "/nome " no começo da caixa, trocando um comando que já estivesse lá. */
export function inserirComando(texto: string, nome: string): string {
  const resto = texto.replace(/^\s*\/[A-Za-z0-9_][A-Za-z0-9_:.-]*[ \t]*/, '');
  return `/${nome} ${resto}`;
}

const ORIGEM: Record<string, string> = { plugin: 'plugin', user: 'seu', mcp: 'MCP', disco: 'skill' };

export function listaHtml(list: readonly ComandoSala[]): string {
  if (!list.length) return '<li class="vazio">Nenhum comando ou skill.</li>';
  return list
    .slice(0, 80)
    .map(
      (c, i) =>
        `<li><button type="button" class="cmd" data-i="${i}"><code>/${esc(c.name)}</code><span class="origem">${esc(ORIGEM[c.source] ?? c.source)}</span>${
          c.description ? `<small>${esc(c.description)}</small>` : ''
        }</button></li>`,
    )
    .join('');
}
