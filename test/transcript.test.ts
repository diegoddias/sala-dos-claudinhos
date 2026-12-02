import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  collectTitleHints,
  deriveState,
  endsWithQuestion,
  classifyActivity,
  extractMessages,
  parseLines,
  parseTaskNotifications,
  splitCompleteLines,
} from '../server/transcript.ts';
import { autoCostume } from '../shared/costume.ts';

const fixture = (name: string) =>
  parseLines(splitCompleteLines(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'), true));

const T0 = Date.parse('2026-01-10T10:00:00.000Z');
const at = (seconds: number) => T0 + seconds * 1000;

describe('parseLines / splitCompleteLines', () => {
  it('descarta a primeira linha cortada quando a leitura começa no meio do arquivo', () => {
    const lines = splitCompleteLines('pe":"user"}\n{"type":"mode","mode":"auto"}\n{"type":"user"', false);
    expect(lines).toEqual(['{"type":"mode","mode":"auto"}', '{"type":"user"']);
    const entries = parseLines(lines);
    expect(entries).toHaveLength(1); // a última está incompleta e é ignorada
    expect(entries[0].type).toBe('mode');
  });
});

describe('títulos', () => {
  it('lê custom-title, cwd, branch e a primeira mensagem', () => {
    const h = collectTitleHints(fixture('parado-fim-de-vez.jsonl'));
    expect(h.customTitle).toBe('Loja de bolos');
    expect(h.cwd).toBe('C:\\Projetos\\loja');
    expect(h.gitBranch).toBe('main');
    expect(h.firstUserText).toBe('Liste os arquivos da pasta');
    expect(h.lastPrompt).toBe('Liste os arquivos da pasta');
  });
});

describe('deriveState', () => {
  it('PARADO quando o assistente terminou a vez sem pergunta', () => {
    const s = deriveState(fixture('parado-fim-de-vez.jsonl'), { now: at(20) });
    expect(s.state).toBe('PARADO');
    expect(s.subagents).toEqual([]);
  });

  it('DUVIDA quando a vez termina com uma pergunta', () => {
    const s = deriveState(fixture('duvida-pergunta-no-fim.jsonl'), { now: at(600) });
    expect(s.state).toBe('DUVIDA');
  });

  it('DUVIDA com AskUserQuestion sem resposta, mesmo bem depois', () => {
    const s = deriveState(fixture('duvida-ask-user-question.jsonl'), { now: at(3600) });
    expect(s.state).toBe('DUVIDA');
    expect(s.reason).toMatch(/pergunta/);
    expect(s.openQuestions).toEqual([{ question: 'Doce ou salgado?', options: [] }]);
  });

  it('TRABALHANDO com ferramenta pendente e evento recente', () => {
    const s = deriveState(fixture('trabalhando-ferramenta.jsonl'), { now: at(30) });
    expect(s.state).toBe('TRABALHANDO');
  });

  it('ferramenta longa esquecida vira PARADO', () => {
    const s = deriveState(fixture('trabalhando-ferramenta.jsonl'), { now: at(3 * 3600) });
    expect(s.state).toBe('PARADO');
  });

  it('ferramenta rápida parada vira DUVIDA (provável permissão)', () => {
    const entries = fixture('trabalhando-ferramenta.jsonl');
    entries[1].raw.message.content[0].name = 'Edit';
    expect(deriveState(entries, { now: at(10) }).state).toBe('TRABALHANDO');
    expect(deriveState(entries, { now: at(120) }).state).toBe('DUVIDA');
  });

  it('esperando o modelo depois de mensagem nova conta como trabalho só por um tempo', () => {
    const entries = fixture('parado-fim-de-vez.jsonl').slice(0, 2);
    expect(deriveState(entries, { now: at(30) }).state).toBe('TRABALHANDO');
    expect(deriveState(entries, { now: at(900) }).state).toBe('PARADO');
  });

  it('interrupção limpa o que estava pendente', () => {
    const s = deriveState(fixture('interrompida.jsonl'), { now: at(5) });
    expect(s.state).toBe('PARADO');
    expect(s.reason).toMatch(/interrompida/);
  });

  it('o mtime do arquivo conta como atividade', () => {
    const entries = fixture('parado-fim-de-vez.jsonl').slice(0, 2);
    expect(deriveState(entries, { now: at(900), fileMtime: at(890) }).state).toBe('TRABALHANDO');
  });

  it('subagentes em segundo plano ficam ativos até a notificação de fim', () => {
    const entries = fixture('subagentes.jsonl');
    const s = deriveState(entries, { now: at(200) });
    expect(s.state).toBe('PARADO');
    expect(s.subagents).toHaveLength(1);
    expect(s.subagents[0]).toMatchObject({ toolUseId: 'toolu_bg1', agentId: 'aaa111', description: 'Ler o backend', agentType: 'Explore', background: true });
    // antes da notificação os dois estavam ativos
    const before = deriveState(entries.slice(0, -1), { now: at(100) });
    expect(before.subagents.map((a) => a.agentId)).toEqual(['aaa111', 'bbb222']);
  });

  it('subagente em segundo plano esquecido some depois de muito tempo', () => {
    const s = deriveState(fixture('subagentes.jsonl'), { now: at(5 * 3600) });
    expect(s.subagents).toHaveLength(0);
  });

  it('subagente síncrono conta enquanto não houver tool_result', () => {
    const entries = fixture('subagentes.jsonl').slice(0, 2);
    entries[1].raw.message.content[0].input.run_in_background = false;
    const s = deriveState(entries, { now: at(60) });
    expect(s.state).toBe('TRABALHANDO');
    expect(s.subagents).toHaveLength(1);
    expect(s.subagents[0].background).toBe(false);
  });
});

describe('endsWithQuestion', () => {
  it.each([
    ['Pronto. Posso publicar?', true],
    ['Feito.\n\n**Quer que eu abra o PR?**', true],
    ['Quer que eu siga? Se sim, aplico a migração.', true],
    ['Corrigi o bug e os testes passam.', false],
    ['```js\nconst x = a ? b : c;\n```\nTudo certo.', false],
    ['Por que isso acontecia? O cache não era limpo. Já corrigi.', false],
  ])('%s → %s', (text, expected) => {
    expect(endsWithQuestion(text)).toBe(expected);
  });
});

describe('parseTaskNotifications', () => {
  it('lê tool-use-id e status', () => {
    const n = parseTaskNotifications('<task-notification>\n<task-id>x1</task-id>\n<tool-use-id>toolu_9</tool-use-id>\n<status>completed</status>\n</task-notification>');
    expect(n).toEqual([{ taskId: 'x1', toolUseId: 'toolu_9', status: 'completed' }]);
  });
});

describe('extractMessages', () => {
  it('junta tool_use com o resultado e pula o pensamento', () => {
    const msgs = extractMessages(fixture('parado-fim-de-vez.jsonl'));
    expect(msgs.map((m) => m.role)).toEqual(['user', 'tool', 'assistant']);
    expect(msgs[1].tool).toMatchObject({ name: 'Bash', summary: 'Listar arquivos', pending: false, result: 'a.txt\nb.txt' });
  });

  it('mostra notificação de tarefa como aviso', () => {
    const msgs = extractMessages(parseLines([
      JSON.stringify({ type: 'user', uuid: 'n', timestamp: '2026-01-10T10:00:00Z', message: { role: 'user', content: '<task-notification><tool-use-id>t</tool-use-id><status>completed</status><summary>Agente terminou</summary></task-notification>' } }),
    ]));
    expect(msgs).toEqual([expect.objectContaining({ role: 'notice', text: 'Agente terminou' })]);
  });

  it('respeita o limite', () => {
    const lines = Array.from({ length: 80 }, (_, i) =>
      JSON.stringify({ type: 'user', uuid: `u${i}`, timestamp: '2026-01-10T10:00:00Z', message: { role: 'user', content: `msg ${i}` } }),
    );
    const msgs = extractMessages(parseLines(lines), 50);
    expect(msgs).toHaveLength(50);
    expect(msgs[49].text).toBe('msg 79');
  });
});

describe('autoCostume', () => {
  it('escolhe pela palavra-chave, título antes da pasta', () => {
    expect(autoCostume('a', 'Pinpad integração portal')).toBe('maquininha');
    expect(autoCostume('a', 'Feature de atendimento no portal')).toBe('headset');
    expect(autoCostume('a', 'Automações RPA')).toBe('antena');
    expect(autoCostume('a', 'Chamados')).toBe('capacete');
    expect(autoCostume('a', 'Sem pista', 'C:\\Github\\portal-da-loja')).toBe('gravata');
  });

  it('sem pista sorteia um chapéu estável pelo id', () => {
    const c = autoCostume('id-fixo', 'Emails');
    expect(autoCostume('id-fixo', 'Emails')).toBe(c);
    expect(['gorro', 'chapeu-festa', 'cartola', 'boina', 'bone', 'coroa']).toContain(c);
  });
});

describe('atividade no código', () => {
  it.each([
    ['Edit', { file_path: 'C:\\repo\\src\\app.ts' }, 'editando', 'editando app.ts'],
    ['Write', { file_path: '/repo/README.md' }, 'editando', 'editando README.md'],
    ['Read', { file_path: '/repo/a.ts' }, 'lendo', 'lendo a.ts'],
    ['Grep', { pattern: 'TODO' }, 'lendo', 'lendo TODO'],
    ['Bash', { command: 'npx vitest run' }, 'testes', undefined],
    ['Bash', { command: 'npm test' }, 'testes', undefined],
    ['PowerShell', { command: 'git commit -m "x"' }, 'commit', 'git commit'],
    ['Bash', { command: 'git push origin hml' }, 'push', 'git push'],
    ['Bash', { command: 'npm run build' }, 'build', undefined],
    ['Bash', { command: 'ls -la' }, 'terminal', undefined],
    ['Bash', { command: 'sleep 100', run_in_background: true }, 'esperando', undefined],
    ['Agent', { description: 'Ler o backend' }, 'agentes', 'chamou agente: Ler o backend'],
    ['WebSearch', { query: 'vite' }, 'web', 'pesquisando na web'],
    ['Monitor', {}, 'esperando', undefined],
  ])('%s %j → %s', (name, input, kind, label) => {
    const a = classifyActivity(name, input);
    expect(a.kind).toBe(kind);
    if (label) expect(a.label).toBe(label);
  });

  it('trabalhando mostra a ferramenta pendente e guarda arquivos tocados', () => {
    const entries = fixture('trabalhando-ferramenta.jsonl');
    expect(deriveState(entries, { now: at(10) }).activity).toMatchObject({ kind: 'testes' });
    entries[1].raw.message.content[0] = { type: 'tool_use', id: 'toolu_e', name: 'Edit', input: { file_path: '/r/x.ts' } };
    const s = deriveState(entries, { now: at(10) });
    expect(s.activity).toMatchObject({ kind: 'editando', detail: '/r/x.ts' });
    expect(s.filesTouched).toEqual(['/r/x.ts']);
  });

  it('parado com agente em segundo plano está "esperando"', () => {
    const s = deriveState(fixture('subagentes.jsonl'), { now: at(200) });
    expect(s.state).toBe('PARADO');
    expect(s.activity).toMatchObject({ kind: 'esperando' });
  });

  it('parado sem nada pendente não tem atividade', () => {
    expect(deriveState(fixture('parado-fim-de-vez.jsonl'), { now: at(20) }).activity).toBeUndefined();
  });
});

describe('ultimaRespostaEm (fim da última vez com texto)', () => {
  const iso = (s: number) => new Date(at(s)).toISOString();
  const user = (s: number, text: string) => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: text } });
  const result = (s: number, id: string) => ({
    type: 'user', timestamp: iso(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
  });
  const asst = (s: number, content: unknown[], stop: string | null, extra: Record<string, unknown> = {}) => ({
    type: 'assistant', timestamp: iso(s), ...extra, message: { role: 'assistant', id: `m${s}`, content, stop_reason: stop, ...((extra.message as object) ?? {}) },
  });
  const text = (t: string) => ({ type: 'text', text: t });
  const tool = (id: string) => ({ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } });
  const run = (rows: unknown[]) => deriveState(parseLines(rows.map((r) => JSON.stringify(r))), { now: at(600) });

  it('end_turn com texto marca o fim da vez', () => {
    const d = run([user(0, 'oi'), asst(5, [text('Olá! Tudo certo.')], 'end_turn')]);
    expect(d.ultimaRespostaEm).toBe(at(5));
  });

  it('texto no meio da vez seguido de ferramenta não conta; só o end_turn final', () => {
    const d = run([
      user(0, 'liste'),
      asst(2, [text('Vou listar.')], 'tool_use'),
      asst(3, [tool('t1')], 'tool_use'),
      result(4, 't1'),
      asst(8, [text('Dois arquivos.')], 'end_turn'),
    ]);
    expect(d.ultimaRespostaEm).toBe(at(8));
  });

  it('vez ainda rodando (ferramenta pendente, texto de passagem) não tem resposta', () => {
    const d = run([user(0, 'liste'), asst(2, [text('Vou listar.')], 'tool_use'), asst(3, [tool('t1')], 'tool_use')]);
    expect(d.ultimaRespostaEm).toBeUndefined();
  });

  it('streaming: bloco de texto sem stop_reason não conta até chegar o fim', () => {
    const partial = [user(0, 'oi'), asst(2, [{ type: 'thinking', thinking: '' }], null), asst(3, [text('Escrevendo…')], null)];
    expect(run(partial).ultimaRespostaEm).toBeUndefined();
    // a mesma mensagem fechada: pensamento e texto em linhas separadas, ambas com end_turn
    const done = run([user(0, 'oi'), asst(2, [{ type: 'thinking', thinking: '' }], 'end_turn'), asst(3, [text('Pronto.')], 'end_turn')]);
    expect(done.ultimaRespostaEm).toBe(at(3));
  });

  it('end_turn sem texto depois de ferramenta (passo final mudo) não conta', () => {
    const d = run([user(0, 'rode'), asst(1, [tool('t1')], 'tool_use'), result(2, 't1'), asst(3, [{ type: 'thinking', thinking: '' }], 'end_turn')]);
    expect(d.ultimaRespostaEm).toBeUndefined();
  });

  it('a resposta anterior continua valendo enquanto uma vez nova roda', () => {
    const d = run([user(0, 'oi'), asst(5, [text('Olá.')], 'end_turn'), user(10, 'e agora?'), asst(11, [tool('t2')], 'tool_use')]);
    expect(d.ultimaRespostaEm).toBe(at(5));
    expect(d.state).toBe('TRABALHANDO');
  });

  it('mensagem sintética do app ("No response requested.") não é resposta', () => {
    const d = run([
      user(0, 'oi'),
      asst(5, [text('Olá.')], 'end_turn'),
      user(10, 'continua'),
      asst(11, [text('No response requested.')], 'stop_sequence', { message: { model: '<synthetic>' } }),
    ]);
    expect(d.ultimaRespostaEm).toBe(at(5));
  });

  it('subagente (sidechain) não conta', () => {
    const d = run([user(0, 'oi'), asst(5, [text('Do agente.')], 'end_turn', { isSidechain: true })]);
    expect(d.ultimaRespostaEm).toBeUndefined();
  });

  it('fixture: fim de vez traz a hora da última fala', () => {
    expect(deriveState(fixture('parado-fim-de-vez.jsonl'), { now: at(600) }).ultimaRespostaEm).toBe(at(9));
  });
});

describe('navegador (último uso do Chrome ou do navegador do app)', () => {
  const iso = (s: number) => new Date(at(s)).toISOString();
  const asst = (s: number, name: string, id: string) => ({
    type: 'assistant', timestamp: iso(s), message: { role: 'assistant', id: `m${s}`, content: [{ type: 'tool_use', id, name, input: {} }], stop_reason: 'tool_use' },
  });
  const run = (rows: unknown[]) => deriveState(parseLines(rows.map((r) => JSON.stringify(r))), { now: at(600) });

  it('marca o último uso e qual navegador', () => {
    expect(run([asst(1, 'Bash', 'a')]).navegador).toBeUndefined();
    expect(run([asst(1, 'mcp__claude-in-chrome__navigate', 'a')]).navegador).toEqual({ tipo: 'chrome', em: at(1) });
    expect(run([asst(1, 'mcp__claude-in-chrome__navigate', 'a'), asst(4, 'mcp__Claude_Browser__computer', 'b')]).navegador).toEqual({ tipo: 'app', em: at(4) });
    expect(run([asst(1, 'mcp__Claude_Browser__computer', 'a'), asst(4, 'mcp__claude-in-chrome__find', 'b'), asst(6, 'Read', 'c')]).navegador).toEqual({ tipo: 'chrome', em: at(4) });
  });

  const result = (s: number, id: string, text: string) => ({
    type: 'user', timestamp: iso(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] },
  });
  it('fechar a última aba do Chrome tira o símbolo; usar de novo volta', () => {
    const abriu = [asst(1, 'mcp__claude-in-chrome__navigate', 'a'), result(2, 'a', 'Navigated')];
    expect(run([...abriu, asst(3, 'mcp__claude-in-chrome__tabs_close_mcp', 'b'), result(4, 'b', 'Closed tab 1. Group is now empty (auto-removed).')]).navegador).toEqual({ tipo: 'chrome', em: at(3), fechou: true });
    expect(run([...abriu, asst(3, 'mcp__claude-in-chrome__tabs_close_mcp', 'b'), result(4, 'b', 'Closed tab 1.')]).navegador?.fechou).toBeUndefined();
    expect(run([...abriu, asst(3, 'mcp__claude-in-chrome__tabs_close_mcp', 'b'), result(4, 'b', 'Group is now empty'), asst(5, 'mcp__claude-in-chrome__navigate', 'c')]).navegador).toEqual({ tipo: 'chrome', em: at(5) });
  });
});
