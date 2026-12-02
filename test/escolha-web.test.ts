// Seletor de modelo/agente e o ciclo dos anexos no crachá (sem DOM).

import { describe, expect, it } from 'vitest';
import { ESCOLHA_PADRAO, abreNaPagina, anexosHtml, chipsDaEscolha, escolhaParaEnvio, linhaModelo, nomeDoModelo, rotuloCiclo, rotuloExpira } from '../web/src/ui/escolha.ts';
import { dicasDosAnexos, recusa, MAX_FILE_BYTES } from '../web/src/ui/anexos.ts';

describe('escolha de modelo e agente', () => {
  it('só manda o que foi escolhido', () => {
    expect(escolhaParaEnvio(ESCOLHA_PADRAO)).toBeUndefined();
    expect(escolhaParaEnvio({ ...ESCOLHA_PADRAO, modelo: 'haiku' })).toEqual({ modelo: 'haiku' });
    expect(escolhaParaEnvio({ ...ESCOLHA_PADRAO, esforco: 'high', agente: 'Explore' })).toEqual({ esforco: 'high', agente: 'Explore' });
    expect(escolhaParaEnvio({ ...ESCOLHA_PADRAO, fixar: true })).toEqual({ fixar: true, modelo: 'padrao' });
  });

  it('nomes dos modelos e a linha do modelo atual', () => {
    expect(nomeDoModelo('claude-opus-5-5')).toBe('Opus 5.5');
    expect(nomeDoModelo('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
    expect(nomeDoModelo('claude-fable-5-1')).toBe('Fable 5.1');
    expect(nomeDoModelo('sonnet')).toBe('Sonnet');
    expect(linhaModelo('claude-opus-5-5', { fixo: 'sonnet', esforcoFixo: 'high' })).toBe('Agora: Opus 5.5 · fixado: Sonnet, alto');
    expect(linhaModelo(undefined, { atual: 'claude-sonnet-5-5' })).toBe('Agora: Sonnet 5.5');
    expect(linhaModelo(undefined, undefined)).toBe('');
  });

  it('chips da resposta enviada', () => {
    expect(chipsDaEscolha({ modelo: 'haiku', esforco: 'low', agente: 'Explore' })).toEqual(['Haiku', 'esforço baixo', 'agente Explore']);
    expect(chipsDaEscolha({ modelo: 'opus', fixar: true })).toEqual(['fixou Opus']);
    expect(chipsDaEscolha({ modelo: 'padrao', fixar: true })).toEqual(['soltou o modelo fixado']);
    expect(chipsDaEscolha(undefined)).toEqual([]);
  });
});

describe('ciclo dos anexos no crachá', () => {
  const agora = Date.parse('2026-11-30T12:00:00Z');
  it('rótulos de cada estado e da validade', () => {
    expect(rotuloCiclo({ id: 'a', nome: 'x.png', tamanho: 1, tipo: '', estado: 'lido', ferramenta: 'Read', lidoEm: agora }).texto).toMatch(/^lido pelo Claude às \d\d:\d\d \(Read\)$/);
    expect(rotuloCiclo({ id: 'a', nome: 'x.png', tamanho: 1, tipo: '', estado: 'nao-lido' }).texto).toBe('não lido');
    expect(rotuloCiclo({ id: 'a', nome: 'x.png', tamanho: 1, tipo: '' }).texto).toBe('enviado');
    expect(rotuloExpira({ id: 'a', nome: 'x', tamanho: 1, tipo: '', expiraEm: agora + 6.5 * 86_400_000 }, agora)).toBe('expira em 7 dias');
    expect(rotuloExpira({ id: 'a', nome: 'x', tamanho: 1, tipo: '', expiraEm: agora + 3600_000 }, agora)).toBe('expira em 1 dia');
    expect(rotuloExpira({ id: 'a', nome: 'x', tamanho: 1, tipo: '', apagado: true }, agora)).toBe('apagado');
  });

  it('HTML escapado, com os arquivos produzidos e sem botão quando apagado', () => {
    const html = anexosHtml(
      [
        { id: 'a1', nome: '<b>.png', tamanho: 1, tipo: '', estado: 'lido', produzidos: ['C:\\repo\\saida.md'] },
        { id: 'a2', nome: 'velho.txt', tamanho: 1, tipo: '', apagado: true },
      ],
      agora,
    );
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;.png');
    expect(html).toContain('✎ saida.md');
    expect(html).toContain('data-anexo="a1"');
    expect(html).not.toContain('data-anexo="a2"');
  });

  it('só imagem raster abre na página', () => {
    expect(abreNaPagina('a.PNG')).toBe(true);
    expect(abreNaPagina('a.svg')).toBe(false);
    expect(abreNaPagina('a.html')).toBe(false);
    expect(abreNaPagina('a.docx')).toBe(false);
  });

  it('aceita os tipos novos, com 25 MB para vídeo, e diz o que o Claude faz com eles', () => {
    expect(recusa({ name: 'a.docx', size: 10, type: '' }, 0)).toBeNull();
    expect(recusa({ name: 'a.mp4', size: MAX_FILE_BYTES + 1, type: 'video/mp4' }, 0)).toBeNull();
    expect(recusa({ name: 'a.mp4', size: 26 * 1024 * 1024, type: 'video/mp4' }, 0)).toContain('25 MB');
    expect(recusa({ name: '.env', size: 10, type: '' }, 0)).toContain('tipo não aceito');
    expect(dicasDosAnexos(['a.docx', 'b.xlsx', 'c.mp3'])).toEqual(['docx/xlsx/pptx: o Claude lê com as skills de documento', 'áudio: o Claude não ouve; só vê o arquivo (metadados, ou transcreve se houver ferramenta)']);
  });
});
