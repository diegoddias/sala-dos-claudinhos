// Perguntas com opções (AskUserQuestion) que o mod sala-ponte publica para a sala responder.
// Funções puras: conferem o formato da pergunta que o mod manda e montam a resposta no formato
// que o Claude Code espera do diálogo ({ "<texto da pergunta>": "<resposta>" }, várias escolhas
// separadas por ", "). Testadas em test/pergunta.test.ts.

export const MAX_QUESTIONS = 4;
export const MAX_OPTIONS = 6;
export const MAX_QUESTION_CHARS = 2000;
export const MAX_HEADER_CHARS = 40;
export const MAX_LABEL_CHARS = 300;
export const MAX_DESCRIPTION_CHARS = 2000;
/** texto livre de "Outro", por pergunta */
export const MAX_OTHER_CHARS = 2000;
/** o mesmo separador do diálogo do Claude Code para várias escolhas */
export const MULTI_SEPARATOR = ', ';

export interface QuestionOption {
  label: string;
  description?: string;
}

export interface Question {
  question: string;
  header: string;
  multiSelect: boolean;
  options: QuestionOption[];
}

/** O que a sala manda para cada pergunta, na mesma ordem das perguntas. */
export interface RoomAnswer {
  escolhas: string[];
  outro?: string;
}

const TOOL_USE_ID = /^[A-Za-z0-9_-]{1,100}$/;

export function validToolUseId(v: unknown): v is string {
  return typeof v === 'string' && TOOL_USE_ID.test(v);
}

function str(v: unknown, max: number, required = true): string | undefined | null {
  if (v === undefined || v === null) return required ? null : undefined;
  if (typeof v !== 'string') return null;
  if (v.length > max) return null;
  if (required && !v.trim()) return null;
  return v;
}

/**
 * Confere as perguntas que o mod mandou (o `questions` do AskUserQuestion). Guarda só o que a
 * sala mostra: pergunta, chip, opções (rótulo e descrição) e se aceita várias. A prévia das
 * opções fica de fora. Qualquer coisa fora do formato: null.
 */
export function parseQuestions(v: unknown): Question[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_QUESTIONS) return null;
  const out: Question[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const q = raw as Record<string, unknown>;
    const question = str(q.question, MAX_QUESTION_CHARS);
    const header = str(q.header, MAX_HEADER_CHARS, false);
    if (!question || header === null) return null;
    // a resposta é indexada pelo texto da pergunta: duas iguais não teriam como ser separadas
    if (seen.has(question)) return null;
    seen.add(question);
    if (q.multiSelect !== undefined && typeof q.multiSelect !== 'boolean') return null;
    const optsRaw = q.options === undefined ? [] : q.options;
    if (!Array.isArray(optsRaw) || optsRaw.length > MAX_OPTIONS) return null;
    const options: QuestionOption[] = [];
    const labels = new Set<string>();
    for (const o of optsRaw) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
      const opt = o as Record<string, unknown>;
      const label = str(opt.label, MAX_LABEL_CHARS);
      const description = str(opt.description, MAX_DESCRIPTION_CHARS, false);
      if (!label || description === null || labels.has(label)) return null;
      labels.add(label);
      options.push(description ? { label, description } : { label });
    }
    out.push({ question, header: header ?? '', multiSelect: q.multiSelect === true, options });
  }
  return out;
}

/**
 * Confere a resposta da sala contra as perguntas e monta o `answers` do AskUserQuestion.
 * Regras: toda pergunta respondida; escolhas só entre as opções dela, sem repetir; pergunta de
 * uma escolha leva uma opção ou um texto em Outro (não os dois); de várias, quantas quiser e
 * mais o Outro; pergunta sem opções, só o Outro.
 */
export function buildAnswers(
  questions: Question[],
  given: unknown,
): { ok: true; answers: Record<string, string> } | { ok: false; erro: string } {
  if (!Array.isArray(given) || given.length !== questions.length) return { ok: false, erro: 'responda todas as perguntas' };
  const answers: Record<string, string> = {};
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]!;
    const a = given[i] as Record<string, unknown> | null;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return { ok: false, erro: 'resposta fora do formato' };
    const escolhas = a.escolhas ?? [];
    if (!Array.isArray(escolhas) || escolhas.some((x) => typeof x !== 'string')) return { ok: false, erro: 'resposta fora do formato' };
    if (a.outro !== undefined && typeof a.outro !== 'string') return { ok: false, erro: 'resposta fora do formato' };
    const outro = typeof a.outro === 'string' ? a.outro.trim() : '';
    if (outro.length > MAX_OTHER_CHARS) return { ok: false, erro: `"Outro" maior que ${MAX_OTHER_CHARS} caracteres` };
    const labels = q.options.map((o) => o.label);
    const picked = new Set<string>();
    for (const e of escolhas as string[]) {
      if (!labels.includes(e)) return { ok: false, erro: 'escolha fora das opções' };
      if (picked.has(e)) return { ok: false, erro: 'escolha repetida' };
      picked.add(e);
    }
    const total = picked.size + (outro ? 1 : 0);
    if (total === 0) return { ok: false, erro: 'responda todas as perguntas' };
    if (!q.multiSelect && total > 1) return { ok: false, erro: 'essa pergunta aceita uma resposta só' };
    // na ordem das opções, como o diálogo faz, e o texto livre no fim
    const parts = labels.filter((l) => picked.has(l));
    if (outro) parts.push(outro);
    answers[q.question] = parts.join(MULTI_SEPARATOR);
  }
  return { ok: true, answers };
}
