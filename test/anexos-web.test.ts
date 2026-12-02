// Regras do crachá para anexos e o seletor de comandos (sem DOM).

import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, nomeDoColado, paraBase64, recusa, tamanho } from '../web/src/ui/anexos.ts';
import { filtrar, inserirComando, listaHtml } from '../web/src/ui/comandos.ts';
import { ReplySender } from '../web/src/ui/reply-keys.ts';

describe('anexos no crachá', () => {
  it('aceita os tipos da lista até 10 MB e no máximo 5', () => {
    expect(recusa({ name: 'a.PNG', size: 10, type: 'image/png' }, 0)).toBeNull();
    expect(recusa({ name: 'a.exe', size: 10, type: '' }, 0)).toContain('tipo não aceito');
    expect(recusa({ name: 'a.pdf', size: MAX_FILE_BYTES + 1, type: 'application/pdf' }, 0)).toContain('10 MB');
    expect(recusa({ name: 'a.txt', size: 0, type: 'text/plain' }, 0)).toContain('vazio');
    expect(recusa({ name: 'a.txt', size: 1, type: 'text/plain' }, 5)).toContain('no máximo 5');
  });

  it('dá nome ao print colado e mostra o tamanho', () => {
    expect(nomeDoColado('image/png', new Date(2026, 10, 30, 9, 5, 7))).toBe('print-20261130-090507.png');
    expect(nomeDoColado('image/jpeg', new Date(2026, 0, 1, 0, 0, 0))).toBe('print-20260101-000000.jpg');
    expect(tamanho(512)).toBe('512 B');
    expect(tamanho(2048)).toBe('2 KB');
    expect(tamanho(3.5 * 1024 * 1024)).toBe('3,5 MB');
  });

  it('converte para base64 sem estourar com arquivo grande', async () => {
    const big = new Uint8Array(200_000).map((_, i) => i % 251);
    expect(await paraBase64(new Blob([big]))).toBe(Buffer.from(big).toString('base64'));
  });

  it('resposta só com anexo pode sair; só texto vazio, não', async () => {
    const sent: string[] = [];
    const s = new ReplySender(async (t) => void sent.push(t));
    expect((await s.submit('   ')).status).toBe('vazia');
    expect((await s.submit('  ', true)).status).toBe('enviada');
    expect(sent).toEqual(['']);
  });
});

describe('seletor de comandos', () => {
  const list = [
    { name: 'graphify', description: 'Grafo de conhecimento', source: 'user' },
    { name: 'revisar-codigo', description: 'Revisão de código', source: 'plugin' },
    { name: 'deploy', description: 'Publica e revisa', source: 'plugin' },
  ];

  it('filtra por nome e descrição, sem acento; nome primeiro', () => {
    expect(filtrar(list, 'revis').map((c) => c.name)).toEqual(['revisar-codigo', 'deploy']);
    expect(filtrar(list, '/graph').map((c) => c.name)).toEqual(['graphify']);
    expect(filtrar(list, 'revisao').map((c) => c.name)).toEqual(['revisar-codigo']);
    expect(filtrar(list, '')).toHaveLength(3);
  });

  it('põe /nome no começo e troca o comando que já estava', () => {
    expect(inserirComando('', 'graphify')).toBe('/graphify ');
    expect(inserirComando('o diff', 'revisar-codigo')).toBe('/revisar-codigo o diff');
    expect(inserirComando('/graphify  o repo', 'deploy')).toBe('/deploy o repo');
  });

  it('escapa nomes e descrições', () => {
    const html = listaHtml([{ name: 'x', description: '<img src=x onerror=1>', source: 'mcp' }]);
    expect(html).not.toContain('<img');
    expect(html).toContain('MCP');
  });
});
