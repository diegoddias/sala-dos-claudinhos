// O seletor "Chamar uma conversa" na tela (sem DOM): filtro, tempo, pasta, a lista em HTML escapado
// e os textos curtos de chamar e tirar da sala.

import { describe, expect, it } from 'vitest';
import { avisoChamada, candidatasHtml, estadoDaLista, filtrarCandidatas, haQuantoTempo, pastaCurta, perguntaTirar } from '../web/src/ui/chamar.ts';
import type { CandidataSala } from '../shared/ponte-lista.ts';

const AGORA = Date.parse('2026-12-01T12:00:00Z');
const lista: CandidataSala[] = [
  { id: 'bbbbbbbb-2222-4222-8222-222222222222', titulo: 'Integração da Cielo', cwd: 'C:\\Github\\pinpad-service', lastActivity: AGORA - 60_000 },
  { id: 'cccccccc-3333-4333-8333-333333333333', titulo: 'Relatório da NIA', cwd: 'C:\\Github\\op-atendimento\\back', lastActivity: AGORA - 3 * 3600_000 },
  { id: 'dddddddd-4444-4444-8444-444444444444', titulo: 'Sem pasta', lastActivity: AGORA - 26 * 3600_000 },
];

describe('filtrarCandidatas', () => {
  it('vazio devolve todas, na mesma ordem', () => {
    expect(filtrarCandidatas(lista, '  ').map((c) => c.titulo)).toEqual(lista.map((c) => c.titulo));
  });
  it('título ou pasta, sem caixa nem acento, todas as palavras', () => {
    expect(filtrarCandidatas(lista, 'integracao').map((c) => c.titulo)).toEqual(['Integração da Cielo']);
    expect(filtrarCandidatas(lista, 'PINPAD').map((c) => c.titulo)).toEqual(['Integração da Cielo']);
    expect(filtrarCandidatas(lista, 'relatorio back').map((c) => c.titulo)).toEqual(['Relatório da NIA']);
    expect(filtrarCandidatas(lista, 'relatorio pinpad')).toEqual([]);
  });
  it('filtra pelo período de atividade (null = todo o período)', () => {
    const agora = 10 * 24 * 3600_000;
    const l = [
      { id: 'a', titulo: 'hoje', lastActivity: agora - 3600_000 },
      { id: 'b', titulo: 'anteontem', lastActivity: agora - 2 * 24 * 3600_000 },
      { id: 'c', titulo: 'velha', lastActivity: agora - 9 * 24 * 3600_000 },
    ];
    expect(filtrarCandidatas(l, '', 24 * 3600_000, agora).map((c) => c.id)).toEqual(['a']);
    expect(filtrarCandidatas(l, '', 3 * 24 * 3600_000, agora).map((c) => c.id)).toEqual(['a', 'b']);
    expect(filtrarCandidatas(l, 'velha', 24 * 3600_000, agora)).toEqual([]);
    expect(filtrarCandidatas(l, '', null, agora).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('haQuantoTempo e pastaCurta', () => {
  it('tempo curto em português', () => {
    expect(haQuantoTempo(AGORA - 10_000, AGORA)).toBe('agora');
    expect(haQuantoTempo(AGORA - 5 * 60_000, AGORA)).toBe('há 5 min');
    expect(haQuantoTempo(AGORA - 3 * 3600_000, AGORA)).toBe('há 3 h');
    expect(haQuantoTempo(AGORA - 26 * 3600_000, AGORA)).toBe('ontem');
    expect(haQuantoTempo(AGORA - 9 * 86_400_000, AGORA)).toBe('há 9 dias');
    expect(haQuantoTempo(AGORA + 60_000, AGORA)).toBe('agora');
  });
  it('as duas últimas pastas', () => {
    expect(pastaCurta('C:\\Github\\op-atendimento\\back')).toBe('…/op-atendimento/back');
    expect(pastaCurta('C:\\Github')).toBe('C:\\Github');
    expect(pastaCurta(undefined)).toBe('pasta desconhecida');
  });
});

describe('candidatasHtml', () => {
  it('um rádio por conversa, marcado o escolhido, com a pasta inteira no title', () => {
    const html = candidatasHtml(lista, lista[1].id, AGORA);
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html.match(/ checked/g)).toHaveLength(1);
    expect(html).toContain(`value="${lista[1].id}" checked`);
    expect(html).toContain('title="C:\\Github\\pinpad-service"');
    expect(html).toContain('há 3 h');
  });
  it('escapa título e pasta', () => {
    const html = candidatasHtml([{ id: 'x', titulo: '<img src=x onerror=alert(1)>', cwd: '"><script>', lastActivity: AGORA }], null, AGORA);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img');
  });
});

describe('textos', () => {
  it('estado da lista', () => {
    expect(estadoDaLista(0, 0, '')).toBe('Todas as conversas deste PC já estão na sala.');
    expect(estadoDaLista(3, 0, '', '24 horas')).toBe('Nenhuma conversa fora da sala em 24 horas.');
    expect(estadoDaLista(3, 0, 'nia', '7 dias')).toBe('Nenhuma conversa com “nia” em 7 dias.');
    expect(estadoDaLista(3, 0, ' nia ')).toBe('Nenhuma conversa com “nia”.');
    expect(estadoDaLista(3, 3, '')).toBe('3 conversas fora da sala.');
    expect(estadoDaLista(3, 1, 'nia')).toBe('1 conversa fora da sala com esse filtro.');
  });
  it('chamar e tirar', () => {
    expect(avisoChamada('Pinpad')).toMatch(/^“Pinpad” foi chamada\./);
    expect(perguntaTirar('Pinpad')).toMatch(/^Tirar “Pinpad” da sala\?/);
  });
});
