// Gerencia a lista das sessões com ponte (%USERPROFILE%\.sala-dos-claudinhos\ponte-sessoes.json).
//
//   npm run ponte -- listar
//   npm run ponte -- adicionar <id | trecho do título> [nome]
//   npm run ponte -- remover <id>
//
// O título vem das mesmas fontes da sala (índice do app desktop, custom-title, ai-title...).
// Só lê os arquivos do Claude; escreve só a lista, de forma atômica.

import { SessionStore } from '../server/sessions.ts';
import { ALLOWLIST_FILE, MAX_NOME, readAllowlist, writeAllowlist, type AllowEntry } from '../server/allowlist.ts';
import { existsSync } from 'node:fs';
import type { SessionInfo } from '../shared/types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sessions(): SessionInfo[] {
  const store = new SessionStore();
  store.refresh();
  return store.getSnapshot();
}

function project(s: SessionInfo | undefined): string {
  return s?.cwd ?? s?.projectSlug ?? '(projeto desconhecido)';
}

function describe(id: string, s: SessionInfo | undefined, nome?: string): string {
  return [`  ${id}`, `    título:  ${s?.title ?? '(não achei a sessão nos últimos 30 dias)'}`, `    projeto: ${project(s)}`]
    .concat(nome ? [`    nome:    ${nome}`] : [])
    .join('\n');
}

/** Lê a lista atual. Arquivo ausente = vazia; malformado = para tudo, sem sobrescrever. */
function current(): AllowEntry[] {
  const list = readAllowlist(ALLOWLIST_FILE);
  if (list) return list;
  if (!existsSync(ALLOWLIST_FILE)) return [];
  console.error(`O arquivo ${ALLOWLIST_FILE} está fora do formato. Corrija ou apague antes; não mexi nele.`);
  process.exit(1);
}

function listar(): void {
  const list = current();
  if (!list.length) {
    console.log(`Nenhuma sessão com ponte. (${ALLOWLIST_FILE})`);
    return;
  }
  const byId = new Map(sessions().map((s) => [s.id.toLowerCase(), s]));
  console.log(`${list.length} ${list.length === 1 ? 'sessão' : 'sessões'} com ponte (${ALLOWLIST_FILE}):\n`);
  for (const e of list) console.log(describe(e.id, byId.get(e.id), e.nome) + '\n');
}

function adicionar(query: string | undefined, nome: string | undefined): void {
  if (!query?.trim()) {
    console.error('Uso: npm run ponte -- adicionar <id | trecho do título> [nome]');
    process.exit(2);
  }
  const all = sessions();
  let id: string;
  let found: SessionInfo | undefined;
  if (UUID.test(query.trim())) {
    id = query.trim().toLowerCase();
    found = all.find((s) => s.id.toLowerCase() === id);
  } else {
    const q = query.toLowerCase();
    const matches = all.filter((s) => s.title.toLowerCase().includes(q));
    if (!matches.length) {
      console.error(`Nenhuma sessão local com "${query}" no título. Nada mudou.`);
      process.exit(1);
    }
    if (matches.length > 1) {
      console.error(`${matches.length} sessões têm "${query}" no título. Nada mudou. Use o id:\n`);
      for (const s of matches) console.error(describe(s.id, s) + '\n');
      process.exit(1);
    }
    found = matches[0];
    id = found.id.toLowerCase();
  }
  const cleanNome = nome?.trim().slice(0, MAX_NOME) || undefined;
  const list = current();
  const i = list.findIndex((e) => e.id === id);
  const entry: AllowEntry = cleanNome ? { id, nome: cleanNome } : i >= 0 ? list[i] : { id };
  if (i >= 0) list[i] = entry;
  else list.push(entry);
  writeAllowlist(list, ALLOWLIST_FILE);
  console.log(`${i >= 0 ? 'Já estava na lista; atualizei' : 'Ponte ligada para'}:\n${describe(id, found, entry.nome)}`);
  if (!found) console.log('\n  Aviso: não achei essa sessão nos transcripts locais; ela entra mesmo assim.');
  console.log('\nO mod da sessão percebe em até ~10 s; a sala mostra a sessão quando o mod se apresentar.');
}

function remover(raw: string | undefined): void {
  if (!raw || !UUID.test(raw.trim())) {
    console.error('Uso: npm run ponte -- remover <id>   (o id completo; veja com "listar")');
    process.exit(2);
  }
  const id = raw.trim().toLowerCase();
  const list = current();
  const entry = list.find((e) => e.id === id);
  if (!entry) {
    console.error(`${id} não está na lista. Nada mudou.`);
    process.exit(1);
  }
  writeAllowlist(
    list.filter((e) => e.id !== id),
    ALLOWLIST_FILE,
  );
  const s = sessions().find((x) => x.id.toLowerCase() === id);
  console.log(`Ponte desligada para:\n${describe(id, s, entry.nome)}`);
  console.log('\nO mod para em até ~10 s e a sala esconde a sessão na hora.');
}

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case 'listar':
    listar();
    break;
  case 'adicionar':
    adicionar(args[0], args.slice(1).join(' ') || undefined);
    break;
  case 'remover':
    remover(args[0]);
    break;
  default:
    console.log(
      [
        'Ponte da Sala dos Claudinhos: quais sessões podem aparecer e receber respostas.',
        '',
        '  npm run ponte -- listar',
        '  npm run ponte -- adicionar <id | trecho do título> [nome]',
        '  npm run ponte -- remover <id>',
        '',
        `Lista: ${ALLOWLIST_FILE}`,
      ].join('\n'),
    );
    if (cmd) process.exit(2);
}
