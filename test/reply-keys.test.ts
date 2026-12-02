import { describe, expect, it } from 'vitest';
import { ReplySender, replyKeyAction } from '../web/src/ui/reply-keys.ts';

describe('teclas da caixa de resposta', () => {
  it('Enter envia', () => {
    expect(replyKeyAction({ key: 'Enter' })).toBe('enviar');
    expect(replyKeyAction({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 })).toBe('enviar');
  });

  it('Shift+Enter quebra linha', () => {
    expect(replyKeyAction({ key: 'Enter', shiftKey: true })).toBe('quebra-linha');
  });

  it('Enter durante a composição da IME é da IME', () => {
    expect(replyKeyAction({ key: 'Enter', isComposing: true })).toBe('nada');
    expect(replyKeyAction({ key: 'Enter', keyCode: 229 })).toBe('nada');
  });

  it('outras teclas não fazem nada', () => {
    expect(replyKeyAction({ key: 'a' })).toBe('nada');
    expect(replyKeyAction({ key: 'Tab' })).toBe('nada');
  });
});

describe('envio da resposta', () => {
  it('não envia texto vazio nem só com espaços', async () => {
    const sent: string[] = [];
    const s = new ReplySender(async (t) => void sent.push(t));
    expect((await s.submit('')).status).toBe('vazia');
    expect((await s.submit('  \n\t ')).status).toBe('vazia');
    expect(sent).toEqual([]);
  });

  it('envia o texto sem os espaços das pontas', async () => {
    const sent: string[] = [];
    const s = new ReplySender(async (t) => void sent.push(t));
    expect((await s.submit('  pode seguir\n')).status).toBe('enviada');
    expect(sent).toEqual(['pode seguir']);
  });

  it('não envia duas vezes enquanto um envio está a caminho', async () => {
    let release!: () => void;
    const sent: string[] = [];
    const s = new ReplySender((t) => {
      sent.push(t);
      return new Promise<void>((r) => (release = r));
    });
    const first = s.submit('oi');
    expect(s.busy).toBe(true);
    expect((await s.submit('oi')).status).toBe('ocupado');
    expect((await s.submit('outra')).status).toBe('ocupado');
    release();
    expect((await first).status).toBe('enviada');
    expect(s.busy).toBe(false);
    expect(sent).toEqual(['oi']);
    // terminado o envio, o próximo sai
    const second = s.submit('de novo');
    release();
    expect((await second).status).toBe('enviada');
    expect(sent).toEqual(['oi', 'de novo']);
  });

  it('falha libera para tentar de novo e traz a mensagem', async () => {
    let fail = true;
    const s = new ReplySender(async () => {
      if (fail) throw new Error('fila cheia');
    });
    expect(await s.submit('oi')).toEqual({ status: 'falhou', erro: 'fila cheia' });
    fail = false;
    expect((await s.submit('oi')).status).toBe('enviada');
  });
});
