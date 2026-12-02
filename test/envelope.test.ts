import { describe, expect, it } from 'vitest';
import { semEnvelopeDaSala } from '../server/transcript.ts';

const FIM = "This is how Claude Code surfaces a prompt a plugin submits between turns \u2014 it starts this turn in the user's place. Address the message above.";

describe('semEnvelopeDaSala', () => {
  it('tira o envelope e fica só o que a pessoa escreveu', () => {
    expect(semEnvelopeDaSala(`The sala-ponte plugin sent a message:\nAcho que vermelho fica melhor\n\n${FIM}`)).toBe('Acho que vermelho fica melhor');
  });
  it('anexos viram os nomes dos arquivos, sem o caminho nem o prefixo do id', () => {
    const t = `The sala-ponte plugin sent a message:\nOlha isso\n\nAnexos enviados pela Sala (abra com a ferramenta Read):\n- C:\\Users\\x\\anexos\\00000000-0000-4000-8000-000000000001\\74981713-d598-42a6-9824-e99a7d3c36c5-print.png\n\n${FIM}`;
    expect(semEnvelopeDaSala(t)).toBe('Olha isso\n\n\u{1F4CE} print.png');
  });
  it('mensagem comum fica como está (null)', () => {
    expect(semEnvelopeDaSala('oi, tudo bem?')).toBeNull();
  });
});
