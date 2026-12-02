// Linha de comando do iniciador (servidor/iniciar.mjs no pacote). A lógica fica em iniciar.ts.

import { principal, type Resultado } from './iniciar.ts';

const json = process.argv.includes('--json');
const escrever = (r: Resultado) => process.stdout.write(json ? JSON.stringify(r) + '\n' : r.mensagem + '\n');

principal(process.argv.slice(2)).then(
  (r) => {
    escrever(r);
    process.exitCode = r.ok ? 0 : 1;
  },
  (err: unknown) => {
    escrever({ ok: false, estado: 'erro', mensagem: `Falha no iniciador: ${(err as Error)?.message ?? 'erro'}` });
    process.exitCode = 1;
  },
);
