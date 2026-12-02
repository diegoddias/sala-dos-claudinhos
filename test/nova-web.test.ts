// Aba "Conversa nova" na tela (sem DOM): filtro das pastas, a lista em HTML escapado, a fase e os textos.

import { describe, expect, it } from 'vitest';
import { avisoDoResultado, avisoEntrou, faseDe, filtrarPastas, pastasHtml, textoPrazo, type PastaConhecida } from '../web/src/ui/nova.ts';

const BS = String.fromCharCode(92);
const win = (...p: string[]) => p.join(BS);
const AGORA = Date.parse('2026-12-01T12:00:00Z');
const pastas: PastaConhecida[] = [
  { pasta: win('C:', 'Github', 'sala-dos-claudinhos'), lastActivity: AGORA - 60_000 },
  { pasta: win('C:', 'Github', 'projetos', 'portal da loja'), lastActivity: AGORA - 3600_000 },
  { pasta: win('C:', 'Users', 'joão', 'Ações'), lastActivity: AGORA - 2 * 86_400_000 },
];

describe('filtrarPastas', () => {
  it('vazio: todas', () => {
    expect(filtrarPastas(pastas, '')).toHaveLength(3);
  });
  it('trecho, sem caixa nem acento, barra de qualquer tipo', () => {
    expect(filtrarPastas(pastas, 'portal').map((p) => p.lastActivity)).toEqual([AGORA - 3600_000]);
    expect(filtrarPastas(pastas, 'joao acoes')).toHaveLength(1);
    expect(filtrarPastas(pastas, 'c:/github/sala')).toHaveLength(1);
    expect(filtrarPastas(pastas, 'D:' + BS + 'nada')).toEqual([]);
  });
});

describe('pastasHtml', () => {
  it('rádio por pasta, nome da última pasta, caminho inteiro no title, escolhida marcada', () => {
    const html = pastasHtml(pastas, pastas[1].pasta, AGORA);
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html.match(/ checked/g)).toHaveLength(1);
    expect(html).toContain('<span class="c-titulo">portal da loja</span>');
    expect(html).toContain(`title="${pastas[1].pasta}"`);
    expect(html).toContain('há 2 dias');
  });
  it('escapa o caminho', () => {
    const html = pastasHtml([{ pasta: 'C:' + BS + '"><img src=x>', lastActivity: AGORA }], '', AGORA);
    expect(html).not.toContain('<img');
    expect(html).toContain('&quot;&gt;&lt;img');
  });
});

describe('fase e textos', () => {
  const pedido = { pasta: 'C:' + BS + 'x', pedidoEm: AGORA, expiraEm: AGORA + 15 * 60_000 };
  it('fase', () => {
    expect(faseDe({})).toBe('escolher');
    expect(faseDe({ pedido })).toBe('esperando');
    expect(faseDe({ resultado: { tipo: 'entrou', id: 'x', rotulo: 'Nova', em: AGORA } })).toBe('entrou');
    expect(faseDe({ resultado: { tipo: 'expirou', em: AGORA } })).toBe('escolher');
  });
  it('prazo, avisos', () => {
    expect(textoPrazo(AGORA + 15 * 60_000, AGORA)).toBe('A espera acaba em 15 min.');
    expect(textoPrazo(AGORA + 20_000, AGORA)).toBe('A espera acaba em 1 min.');
    expect(avisoDoResultado({ resultado: { tipo: 'expirou', em: AGORA } })).toMatch(/acabou/);
    expect(avisoDoResultado({ resultado: { tipo: 'falhou', erro: 'lista fora do formato', em: AGORA } })).toMatch(/lista fora do formato/);
    expect(avisoDoResultado({})).toBe('');
    expect(avisoEntrou('Nova')).toBe('Conversa nova entrou na sala: “Nova”.');
  });
});
