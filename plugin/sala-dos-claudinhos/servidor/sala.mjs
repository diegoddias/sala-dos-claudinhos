// Sala dos Claudinhos 0.3.0: gerado por npm run plugin a partir do código. Não edite aqui.

// server/index.ts
import { createServer } from "node:http";
import { existsSync as existsSync3 } from "node:fs";
import { join as join10, normalize as normalize2 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// server/sessions.ts
import { join as join2 } from "node:path";
import { EventEmitter } from "node:events";
import { watch } from "node:fs";

// shared/costume.ts
var COSTUMES = [
  "maquininha",
  "headset",
  "antena",
  "capacete",
  "gravata",
  "gorro",
  "chapeu-festa",
  "cartola",
  "boina",
  "bone",
  "coroa",
  "nenhuma"
];
var RULES = [
  [/pinpad|cielo|maquininha|pagamento|estorno/, "maquininha"],
  [/atendimento|opatendimento|whatsapp|\bsac\b|chat/, "headset"],
  [/rpa|rob[oô]|automa[cç]/, "antena"],
  [/chamado/, "capacete"],
  [/portal|agente/, "gravata"]
];
var RANDOM_HATS = ["gorro", "chapeu-festa", "cartola", "boina", "bone", "coroa"];
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function autoCostume(id, title, cwd = "") {
  for (const text of [title, cwd]) {
    const t = text.toLowerCase();
    for (const [re, c] of RULES) if (re.test(t)) return c;
  }
  return RANDOM_HATS[hashString(id) % RANDOM_HATS.length];
}
function isCostume(v) {
  return typeof v === "string" && COSTUMES.includes(v);
}

// server/files.ts
import { openSync, readSync, closeSync, statSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";

// shared/types.ts
function navegadorDaFerramenta(nome) {
  if (nome.startsWith("mcp__claude-in-chrome__")) return "chrome";
  if (nome.startsWith("mcp__Claude_Browser__") || nome.startsWith("mcp__Claude_Preview__")) return "app";
  return null;
}
var DEFAULT_CONFIG = {
  onlyRecent: true,
  hoursWindow: 24,
  maxAvatars: 12,
  sound: false,
  sessions: {}
};

// server/transcript.ts
function parseLines(lines) {
  const out = [];
  for (const line of lines) {
    if (!line || line[0] !== "{") continue;
    let raw;
    try {
      raw = JSON.parse(line);
    } catch {
      continue;
    }
    if (!raw || typeof raw.type !== "string") continue;
    const ts = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) || 0 : 0;
    out.push({ raw, type: raw.type, ts });
  }
  return out;
}
function splitCompleteLines(text, startsAtFileBeginning) {
  const lines = text.split("\n");
  if (!startsAtFileBeginning) lines.shift();
  return lines.map((l) => l.replace(/\r$/, "")).filter(Boolean);
}
function collectTitleHints(entries) {
  const h = {};
  for (const e of entries) {
    const r = e.raw;
    if (e.type === "custom-title" && typeof r.customTitle === "string" && r.customTitle.trim()) h.customTitle = r.customTitle.trim();
    else if (e.type === "ai-title" && typeof r.aiTitle === "string" && r.aiTitle.trim()) h.aiTitle = r.aiTitle.trim();
    else if (e.type === "agent-name" && typeof r.agentName === "string" && r.agentName.trim()) h.agentName = r.agentName.trim();
    else if (e.type === "last-prompt" && typeof r.lastPrompt === "string" && r.lastPrompt.trim()) h.lastPrompt = r.lastPrompt.trim();
    if (typeof r.cwd === "string") h.cwd = r.cwd;
    if (typeof r.gitBranch === "string" && r.gitBranch) h.gitBranch = r.gitBranch;
    if (!h.firstUserText && e.type === "user" && !r.isMeta && !r.toolUseResult) {
      const t = humanText(r);
      if (t && !t.startsWith("<")) h.firstUserText = t;
    }
  }
  return h;
}
function snippet(text, max = 48) {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1).trimEnd() + "\u2026" : one;
}
function textoDoResultado(b) {
  const c = b.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((x) => x && typeof x === "object" && typeof x.text === "string" ? x.text : "").join(" ");
  return "";
}
var END_REASONS = /* @__PURE__ */ new Set(["end_turn", "stop_sequence", "max_tokens", "refusal"]);
var AGENT_TOOLS = /* @__PURE__ */ new Set(["Agent", "Task"]);
var QUESTION_TOOLS = /* @__PURE__ */ new Set(["AskUserQuestion", "ExitPlanMode"]);
var LONG_TOOLS = /* @__PURE__ */ new Set([
  "Bash",
  "PowerShell",
  "Agent",
  "Task",
  "Monitor",
  "WebFetch",
  "WebSearch",
  "Skill",
  "Workflow",
  "Artifact"
]);
var DONE_STATUSES = /^(completed|failed|killed|stopped|cancelled|canceled|error|timeout)$/i;
function contentBlocks(r) {
  const c = r?.message?.content;
  return Array.isArray(c) ? c : [];
}
function humanText(r) {
  const c = r?.message?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    if (c.some((b) => b?.type === "tool_result")) return "";
    return c.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
  }
  return "";
}
function parseTaskNotifications(text) {
  const out = [];
  const re = /<task-notification>([\s\S]*?)<\/task-notification>/g;
  let m;
  while (m = re.exec(text)) {
    const body = m[1];
    const pick = (tag) => body.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1]?.trim();
    out.push({ toolUseId: pick("tool-use-id"), taskId: pick("task-id"), status: pick("status") });
  }
  return out;
}
function endsWithQuestion(text) {
  if (!text) return false;
  let t = text.replace(/```[\s\S]*?```/g, " ").trim();
  if (!t) return false;
  const paragraphs = t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const last = paragraphs[paragraphs.length - 1] ?? "";
  const lastLine = last.split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
  const clean = (s) => s.replace(/[*_`)\]"'”»]+$/g, "").trim();
  if (clean(lastLine).endsWith("?")) return true;
  if (/\?/.test(last) && /(^|[\s(])(quer|queres|posso|prefere|confirma|devo|pode|podemos|sigo|seguimos|faço|aplico|publico|mando|shall i|should i|do you want|want me to|can i)\b/i.test(last)) {
    return true;
  }
  return false;
}
function questionsOf(input) {
  if (!input || !Array.isArray(input.questions)) return [];
  return input.questions.filter((q) => q && typeof q.question === "string").slice(0, 6).map((q) => ({
    question: snippet(q.question, 400),
    options: Array.isArray(q.options) ? q.options.map((o) => typeof o === "string" ? o : typeof o?.label === "string" ? o.label : "").filter(Boolean).slice(0, 8).map((o) => snippet(o, 120)) : []
  }));
}
var EDIT_TOOLS = /* @__PURE__ */ new Set(["Edit", "Write", "NotebookEdit", "MultiEdit"]);
var READ_TOOLS = /* @__PURE__ */ new Set(["Read", "Grep", "Glob", "LS", "NotebookRead"]);
var SHELL_TOOLS = /* @__PURE__ */ new Set(["Bash", "PowerShell"]);
function baseName(p) {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}
function classifyActivity(name, input) {
  const i = input && typeof input === "object" ? input : {};
  if (EDIT_TOOLS.has(name)) {
    const f = String(i.file_path ?? i.notebook_path ?? "");
    return { kind: "editando", label: f ? `editando ${baseName(f)}` : "editando", detail: f || void 0, tool: name };
  }
  if (READ_TOOLS.has(name)) {
    const what = String(i.file_path ?? i.pattern ?? i.path ?? "");
    const short = i.file_path ? baseName(String(i.file_path)) : snippet(what, 40);
    return { kind: "lendo", label: short ? `lendo ${short}` : "lendo", detail: what || void 0, tool: name };
  }
  if (SHELL_TOOLS.has(name)) {
    const cmd = String(i.command ?? "");
    const detail = snippet(cmd, 200) || void 0;
    const c = cmd.toLowerCase();
    const short = snippet(String(i.description ?? cmd), 48);
    if (i.run_in_background === true) return { kind: "esperando", label: `em segundo plano: ${short}`, detail, tool: name };
    if (/\bgit\s+push\b/.test(c)) return { kind: "push", label: "git push", detail, tool: name };
    if (/\bgit\s+commit\b/.test(c)) return { kind: "commit", label: "git commit", detail, tool: name };
    if (/\b(vitest|jest|pytest|mocha|playwright\s+test|dotnet\s+test|go\s+test|cargo\s+test|(npm|pnpm|yarn|bun)\s+(run\s+)?test)\b/.test(c)) {
      return { kind: "testes", label: `testes: ${short}`, detail, tool: name };
    }
    if (/\b((npm|pnpm|yarn|bun)\s+(run\s+)?build|vite\s+build|tsc|dotnet\s+(build|publish)|msbuild|cargo\s+build|go\s+build|mvn|gradle|make|docker\s+build)\b/.test(c)) {
      return { kind: "build", label: `build: ${short}`, detail, tool: name };
    }
    return { kind: "terminal", label: short ? `terminal: ${short}` : "terminal", detail, tool: name };
  }
  if (AGENT_TOOLS.has(name)) return { kind: "agentes", label: `chamou agente: ${snippet(String(i.description ?? "subagente"), 40)}`, tool: name };
  if (name === "WebFetch" || name === "WebSearch") {
    const what = String(i.url ?? i.query ?? "");
    return { kind: "web", label: name === "WebSearch" ? "pesquisando na web" : "lendo na web", detail: snippet(what, 200) || void 0, tool: name };
  }
  if (name === "Monitor" || name === "TaskOutput" || name === "BashOutput") return { kind: "esperando", label: "esperando uma tarefa", tool: name };
  return { kind: "outra", label: snippet(name, 40), tool: name };
}
var RECUSA = /^\s*(\[Request interrupted|The user doesn't want to proceed|User rejected|Permission to use .* (was|has been) denied)/i;
var TESTE_FALHOU = /\b[1-9]\d* (failed|failing|failures?|errors?)\b|^\s*FAIL\b|\bTests? failed\b/im;
function comemoracaoDe(nome, input, resultado) {
  const texto = textoDoResultado(resultado);
  if (resultado.is_error === true) return RECUSA.test(texto) ? null : "erro";
  if (!SHELL_TOOLS.has(nome)) return null;
  const kind = classifyActivity(nome, input).kind;
  if (kind === "push" || kind === "commit") return kind;
  if (kind === "testes") return TESTE_FALHOU.test(texto) ? null : "testes";
  return null;
}
function summarizeAgent(p, background, agentId) {
  const input = p.input ?? {};
  return {
    toolUseId: p.id,
    agentId,
    description: typeof input.description === "string" && input.description ? input.description : "subagente",
    agentType: typeof input.subagent_type === "string" ? input.subagent_type : void 0,
    background
  };
}
function deriveState(entries, opts) {
  const now = opts.now;
  const modelWindow = opts.modelWindowMs ?? 18e4;
  const permissionAfter = opts.permissionAfterMs ?? 45e3;
  const longWindow = opts.longToolWindowMs ?? 10 * 6e4;
  const doubtExpires = opts.doubtExpiresMs ?? 6 * 36e5;
  const bgStale = opts.backgroundAgentStaleMs ?? 2 * 36e5;
  const pending = /* @__PURE__ */ new Map();
  const background = /* @__PURE__ */ new Map();
  let lastTs = 0;
  let last = "none";
  let lastAssistantText = "";
  let stepHasText = false;
  let ultimaRespostaEm;
  let lastTool = null;
  let navegador;
  let festa;
  let tropeco;
  const files = [];
  const bgShell = /* @__PURE__ */ new Map();
  const finishTask = (toolUseId, status) => {
    if (!toolUseId) return;
    if (status && !DONE_STATUSES.test(status)) return;
    background.delete(toolUseId);
    bgShell.delete(toolUseId);
  };
  for (const e of entries) {
    const r = e.raw;
    if (e.ts > lastTs) lastTs = e.ts;
    if (e.type === "assistant") {
      if (r.isSidechain) continue;
      const synthetic = r.message?.model === "<synthetic>" || r.isApiErrorMessage === true;
      const blocks = contentBlocks(r);
      let hasTool = false;
      for (const b of blocks) {
        if (b?.type === "tool_use" && typeof b.id === "string") {
          hasTool = true;
          const p = { id: b.id, name: String(b.name ?? ""), ts: e.ts, input: b.input };
          pending.set(b.id, p);
          if (!QUESTION_TOOLS.has(p.name)) lastTool = p;
          const nav = navegadorDaFerramenta(p.name);
          if (nav && e.ts && (!navegador || e.ts >= navegador.em)) navegador = { tipo: nav, em: e.ts };
          const f = EDIT_TOOLS.has(p.name) ? b.input?.file_path ?? b.input?.notebook_path : void 0;
          if (typeof f === "string" && f) {
            const k = files.indexOf(f);
            if (k >= 0) files.splice(k, 1);
            files.unshift(f);
          }
        } else if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
          lastAssistantText = b.text;
          if (!synthetic) stepHasText = true;
        }
      }
      const stop = r.message?.stop_reason;
      if (hasTool) last = "assistant_tool";
      else if (END_REASONS.has(stop)) {
        last = "assistant_end";
        if (stepHasText && e.ts) ultimaRespostaEm = Math.max(ultimaRespostaEm ?? 0, e.ts);
      } else if (blocks.length) last = "assistant_partial";
      continue;
    }
    if (e.type === "user") {
      if (r.isSidechain) continue;
      const blocks = contentBlocks(r);
      const results = blocks.filter((b) => b?.type === "tool_result");
      if (results.length) {
        for (const b of results) {
          const id = b.tool_use_id;
          const p = pending.get(id);
          if (!p) continue;
          pending.delete(id);
          const c = e.ts ? comemoracaoDe(p.name, p.input, b) : null;
          if (c === "erro") tropeco = { em: e.ts };
          else if (c) festa = { tipo: c, em: e.ts };
          if (navegador?.tipo === "chrome" && p.name === "mcp__claude-in-chrome__tabs_close_mcp" && /Group is now empty/i.test(textoDoResultado(b))) {
            navegador = { ...navegador, fechou: true };
          }
          const tur = r.toolUseResult;
          const asyncLaunch = AGENT_TOOLS.has(p.name) && tur && (tur.isAsync === true || tur.status === "async_launched");
          if (asyncLaunch) background.set(id, { tool: p, agentId: typeof tur.agentId === "string" ? tur.agentId : void 0 });
          else if (SHELL_TOOLS.has(p.name) && p.input?.run_in_background === true) bgShell.set(id, p);
        }
        last = "tool_result";
        stepHasText = false;
        continue;
      }
      if (r.isMeta) continue;
      const text = humanText(r);
      for (const n of parseTaskNotifications(text)) finishTask(n.toolUseId, n.status);
      if (/^\[Request interrupted by user/.test(text.trim())) {
        pending.clear();
        lastTool = null;
        last = "interrupted";
        continue;
      }
      if (text.trim()) {
        last = "user";
        lastAssistantText = "";
        stepHasText = false;
      }
      continue;
    }
    if (e.type === "queue-operation" && typeof r.content === "string") {
      for (const n of parseTaskNotifications(r.content)) finishTask(n.toolUseId, n.status);
      continue;
    }
  }
  const lastActivity = Math.max(lastTs, opts.fileMtime ?? 0);
  const age = now - lastActivity;
  const subagents = [];
  const turnAlive = last !== "interrupted";
  for (const p of pending.values()) {
    if (AGENT_TOOLS.has(p.name) && turnAlive && now - p.ts < longWindow * 3) subagents.push(summarizeAgent(p, false));
  }
  for (const { tool, agentId } of background.values()) {
    if (now - lastActivity < bgStale) subagents.push(summarizeAgent(tool, true, agentId));
  }
  const filesTouched = files.slice(0, 12);
  const activityFor = (state) => {
    if (state === "TRABALHANDO") {
      const blocking2 = [...pending.values()].filter((p) => !QUESTION_TOOLS.has(p.name));
      const agent = blocking2.find((p) => AGENT_TOOLS.has(p.name));
      const tool = agent ?? blocking2[blocking2.length - 1] ?? (last === "tool_result" ? lastTool : null);
      if (tool) return classifyActivity(tool.name, tool.input);
      return { kind: "pensando", label: "pensando" };
    }
    const waiting = (bgShell.size > 0 || background.size > 0) && now - lastActivity < bgStale;
    if (waiting) {
      const n = bgShell.size + background.size;
      return { kind: "esperando", label: n === 1 ? "esperando 1 tarefa em segundo plano" : `esperando ${n} tarefas em segundo plano` };
    }
    return void 0;
  };
  const result = (state, reason) => ({
    state,
    reason,
    lastActivity,
    subagents,
    filesTouched,
    activity: activityFor(state),
    ...ultimaRespostaEm ? { ultimaRespostaEm } : {},
    ...navegador ? { navegador } : {},
    ...festa ? { festa } : {},
    ...tropeco ? { tropeco } : {}
  });
  if (last === "interrupted") return result("PARADO", "interrompida pelo usu\xE1rio");
  const question = [...pending.values()].find((p) => QUESTION_TOOLS.has(p.name));
  if (question) {
    if (now - question.ts < doubtExpires) {
      const qs = questionsOf(question.input);
      if (qs.length) return { ...result("DUVIDA", "fez uma pergunta e espera resposta no app"), openQuestions: qs };
      return result("DUVIDA", question.name === "ExitPlanMode" ? "plano esperando sua aprova\xE7\xE3o" : "fez uma pergunta e espera resposta");
    }
    return result("PARADO", "pergunta antiga sem resposta");
  }
  if (last === "assistant_end") {
    if (endsWithQuestion(lastAssistantText) && age < doubtExpires) return result("DUVIDA", "terminou a vez com uma pergunta");
    return result("PARADO", "terminou a vez");
  }
  if (last === "none") return result("PARADO", "sem conversa recente");
  const blocking = [...pending.values()].filter((p) => !QUESTION_TOOLS.has(p.name));
  if (blocking.length) {
    const oldest = blocking.reduce((a, b) => a.ts <= b.ts ? a : b);
    const isLong = blocking.some((p) => LONG_TOOLS.has(p.name));
    if (isLong) {
      if (age < longWindow) return result("TRABALHANDO", `rodando ${oldest.name}`);
      return result("PARADO", `${oldest.name} sem not\xEDcia h\xE1 muito tempo`);
    }
    if (age < permissionAfter) return result("TRABALHANDO", `usando ${oldest.name}`);
    if (age < doubtExpires) return result("DUVIDA", `parada em ${oldest.name}: talvez esperando permiss\xE3o`);
    return result("PARADO", "ferramenta antiga sem resposta");
  }
  if (age < modelWindow) return result("TRABALHANDO", "pensando");
  return result("PARADO", "sem atividade recente");
}
var MAX_TEXT = 6e3;
var MAX_RESULT = 600;
function clip(s, max) {
  return s.length > max ? s.slice(0, max) + "\n\u2026" : s;
}
function stripReminders(s) {
  return s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
}
function toolSummary(name, input) {
  if (!input || typeof input !== "object") return "";
  const pick = input.description ?? input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.skill ?? input.prompt ?? "";
  if (name === "AskUserQuestion" && Array.isArray(input.questions)) {
    return input.questions.map((q) => q?.question).filter(Boolean).join(" / ");
  }
  return snippet(typeof pick === "string" ? pick : JSON.stringify(pick), 140);
}
function resultText(b) {
  const c = b?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((x) => x?.type === "text" ? x.text : x?.type === "image" ? "[imagem]" : "").join("\n");
  return "";
}
var ENVELOPE_INICIO = /^The sala-ponte plugin sent a message:\s*\n/;
var ENVELOPE_FIM = /\n+This is how Claude Code surfaces a prompt a plugin submits between turns[\s\S]*$/;
var ANEXOS_DA_SALA = /\n*Anexos enviados pela Sala \(abra com a ferramenta Read\):\n((?:- [^\n]+\n?)+)/;
function semEnvelopeDaSala(text) {
  if (!ENVELOPE_INICIO.test(text)) return null;
  let t = text.replace(ENVELOPE_INICIO, "").replace(ENVELOPE_FIM, "");
  t = t.replace(ANEXOS_DA_SALA, (_m, linhas) => {
    const nomes = linhas.split("\n").map((l) => l.replace(/^- /, "").trim()).filter(Boolean).map((caminho) => (caminho.split(/[\\/]/).pop() ?? caminho).replace(/^[0-9a-f-]{36}-/i, ""));
    return nomes.length ? `

\u{1F4CE} ${nomes.join(" \xB7 ")}` : "";
  });
  return t.trim();
}
function extractMessages(entries, limit = 50) {
  const msgs = [];
  const byTool = /* @__PURE__ */ new Map();
  for (const e of entries) {
    const r = e.raw;
    if (e.type === "assistant") {
      for (const b of contentBlocks(r)) {
        if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
          msgs.push({ id: `${r.uuid ?? msgs.length}-t`, role: "assistant", ts: e.ts, text: clip(b.text, MAX_TEXT) });
        } else if (b?.type === "tool_use") {
          const m = {
            id: String(b.id ?? r.uuid),
            role: "tool",
            ts: e.ts,
            tool: { name: String(b.name ?? "?"), summary: toolSummary(String(b.name), b.input), pending: true }
          };
          msgs.push(m);
          if (b.id) byTool.set(b.id, m);
        }
      }
    } else if (e.type === "user") {
      const blocks = contentBlocks(r);
      const results = blocks.filter((b) => b?.type === "tool_result");
      if (results.length) {
        for (const b of results) {
          const m = byTool.get(b.tool_use_id);
          if (m?.tool) {
            m.tool.pending = false;
            m.tool.isError = b.is_error === true;
            m.tool.result = clip(resultText(b).trim(), MAX_RESULT);
          }
        }
        continue;
      }
      if (r.isMeta) continue;
      const text = humanText(r);
      const notes = parseTaskNotifications(text);
      if (notes.length) {
        const summary = text.match(/<summary>([\s\S]*?)<\/summary>/)?.[1]?.trim();
        msgs.push({ id: String(r.uuid ?? msgs.length), role: "notice", ts: e.ts, text: summary ? snippet(summary, 200) : "tarefa em segundo plano terminou" });
        continue;
      }
      const clean = stripReminders(text);
      if (!clean) continue;
      if (/^\[Request interrupted by user/.test(clean)) {
        msgs.push({ id: String(r.uuid ?? msgs.length), role: "notice", ts: e.ts, text: "interrompida pelo usu\xE1rio" });
        continue;
      }
      if (clean.startsWith("<command-") || clean.startsWith("<local-command")) continue;
      const daSala = semEnvelopeDaSala(clean);
      if (daSala !== null) {
        if (daSala) msgs.push({ id: String(r.uuid ?? msgs.length), role: "user", ts: e.ts, text: clip(daSala, MAX_TEXT), viaSala: true });
        continue;
      }
      msgs.push({ id: String(r.uuid ?? msgs.length), role: "user", ts: e.ts, text: clip(clean, MAX_TEXT) });
    }
  }
  return msgs.slice(-limit);
}

// server/files.ts
var CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
var PROJECTS_DIR = join(CLAUDE_DIR, "projects");
function pastaDosApps(plataforma = process.platform, env = process.env, home = homedir()) {
  if (plataforma === "win32") return env.APPDATA || void 0;
  if (plataforma === "darwin") return posix.join(home, "Library", "Application Support");
  return env.XDG_CONFIG_HOME || posix.join(home, ".config");
}
function desktopSessionRoots(base = pastaDosApps()) {
  if (!base) return [];
  const roots = [];
  for (const name of safeReaddir(base)) {
    if (!/^Claude/i.test(name)) continue;
    const dir = join(base, name, "claude-code-sessions");
    if (isDir(dir)) roots.push(dir);
  }
  return roots;
}
function safeReaddir(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
function isDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
function safeStat(p) {
  try {
    return statSync(p);
  } catch {
    return null;
  }
}
function readJson(p) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}
function readTailLines(file, maxBytes) {
  const st = safeStat(file);
  if (!st) return { lines: [], wholeFile: true };
  const size = st.size;
  const n = Math.min(size, maxBytes);
  const start = size - n;
  const buf = Buffer.alloc(n);
  const fd = openSync(file, "r");
  try {
    readSync(fd, buf, 0, n, start);
  } finally {
    closeSync(fd);
  }
  return { lines: splitCompleteLines(buf.toString("utf8"), start === 0), wholeFile: start === 0 };
}
function readHeadLines(file, maxBytes) {
  const st = safeStat(file);
  if (!st) return [];
  const n = Math.min(st.size, maxBytes);
  const buf = Buffer.alloc(n);
  const fd = openSync(file, "r");
  try {
    readSync(fd, buf, 0, n, 0);
  } finally {
    closeSync(fd);
  }
  const lines = buf.toString("utf8").split("\n");
  if (n < st.size) lines.pop();
  return lines.map((l) => l.replace(/\r$/, "")).filter(Boolean);
}

// server/ciclo.ts
var WRITE_TOOLS = /* @__PURE__ */ new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
var END_REASONS2 = /* @__PURE__ */ new Set(["end_turn", "stop_sequence", "max_tokens", "refusal"]);
var SLACK_MS = 5e3;
var MAX_PRODUZIDOS = 6;
var norm = (s) => s.replace(/\\+/g, "/").toLowerCase();
function strings(v, out, depth = 0) {
  if (depth > 6 || out.length > 200) return;
  if (typeof v === "string") out.push(norm(v));
  else if (Array.isArray(v)) for (const x of v) strings(x, out, depth + 1);
  else if (v && typeof v === "object") for (const x of Object.values(v)) strings(x, out, depth + 1);
}
function baseName2(p) {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}
function scan(entries, desde) {
  const tools = [];
  const ends = [];
  for (const e of entries) {
    if (e.type !== "assistant" || !e.ts || e.ts < desde) continue;
    const r = e.raw;
    if (r?.isSidechain) continue;
    const blocks = Array.isArray(r?.message?.content) ? r.message.content : [];
    let hasTool = false;
    for (const b of blocks) {
      if (b?.type !== "tool_use") continue;
      hasTool = true;
      const texts = [];
      strings(b.input, texts);
      const name = String(b.name ?? "");
      tools.push({ name, ts: e.ts, texts, input: b.input });
    }
    if (!hasTool && END_REASONS2.has(r?.message?.stop_reason)) ends.push(e.ts);
  }
  return { tools, ends };
}
function toolLabel(t) {
  const input = t.input;
  if (t.name === "Skill" && input && typeof input.skill === "string") return `Skill ${input.skill}`.slice(0, 80);
  return t.name.slice(0, 80);
}
function cicloDosAnexos(entries, anexos, entregueEm) {
  if (entregueEm === void 0) return anexos.map(() => ({ estado: "enviado", produzidos: [] }));
  const desde = entregueEm - SLACK_MS;
  const { tools, ends } = scan(entries, desde);
  const proprios = new Set(anexos.map((a) => norm(a.caminho)));
  const fimDepois = (t) => ends.find((x) => x >= t);
  return anexos.map((a) => {
    const chave = norm(baseName2(a.caminho));
    const leitura = chave ? tools.find((t) => t.texts.some((s) => s.includes(chave))) : void 0;
    const inicio = leitura?.ts ?? entregueEm;
    const fim = fimDepois(inicio);
    const produzidos = [];
    for (const t of tools) {
      if (!WRITE_TOOLS.has(t.name) || t.ts < inicio - SLACK_MS || fim !== void 0 && t.ts > fim) continue;
      const input = t.input;
      const f = input?.file_path ?? input?.notebook_path;
      if (typeof f !== "string" || !f || proprios.has(norm(f)) || produzidos.includes(f)) continue;
      produzidos.push(f.slice(0, 500));
      if (produzidos.length >= MAX_PRODUZIDOS) break;
    }
    if (leitura) return { estado: "lido", lidoEm: leitura.ts, ferramenta: toolLabel(leitura), produzidos };
    if (fimDepois(entregueEm) !== void 0) return { estado: "nao-lido", produzidos };
    return { estado: "entregue", produzidos };
  });
}
function ultimoModelo(entries) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.type !== "assistant" || e.raw?.isSidechain) continue;
    const m = e.raw?.message?.model;
    if (typeof m === "string" && m && m !== "<synthetic>" && /^[A-Za-z0-9._:@\[\]-]{1,100}$/.test(m)) return m;
  }
  return void 0;
}

// server/sessions.ts
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var AGENT_ID = /^[A-Za-z0-9_-]{1,80}$/;
var TAIL_BYTES = 512 * 1024;
var TAIL_BYTES_MAX = 4 * 1024 * 1024;
var MESSAGES_TAIL_BYTES = 2 * 1024 * 1024;
var HEAD_BYTES = 128 * 1024;
var RETENTION_MS = Number.POSITIVE_INFINITY;
var KEEP_ENTRIES_MS = 8 * 36e5;
var SUBAGENT_FRESH_MS = 9e4;
var SUBAGENT_SILENT_MS = 20 * 6e4;
var SUBAGENT_SCAN_MS = 2 * 36e5;
var SessionStore = class extends EventEmitter {
  cache = /* @__PURE__ */ new Map();
  desktop = /* @__PURE__ */ new Map();
  desktopFiles = /* @__PURE__ */ new Map();
  snapshot = [];
  snapshotJson = "";
  timer = null;
  debounce = null;
  watchers = [];
  start(pollMs = 3e3) {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), pollMs);
    const watchDir = (dir) => {
      try {
        const w = watch(dir, { recursive: true }, () => this.schedule());
        w.on("error", () => {
        });
        this.watchers.push(w);
      } catch {
      }
    };
    if (isDir(PROJECTS_DIR)) watchDir(PROJECTS_DIR);
    for (const root of desktopSessionRoots()) watchDir(root);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    for (const w of this.watchers) w.close();
  }
  schedule() {
    if (this.debounce) return;
    this.debounce = setTimeout(() => {
      this.debounce = null;
      this.refresh();
    }, 500);
  }
  getSnapshot() {
    return this.snapshot;
  }
  refresh() {
    const now = Date.now();
    this.loadDesktopIndex();
    const seen = /* @__PURE__ */ new Set();
    for (const slug of safeReaddir(PROJECTS_DIR)) {
      const dir = join2(PROJECTS_DIR, slug);
      for (const name of safeReaddir(dir)) {
        if (!name.endsWith(".jsonl")) continue;
        const id = name.slice(0, -6);
        if (!UUID.test(id)) continue;
        const file = join2(dir, name);
        const st = safeStat(file);
        if (!st || !st.isFile()) continue;
        const mtime = st.mtimeMs;
        if (now - mtime > RETENTION_MS) continue;
        seen.add(id);
        const prev = this.cache.get(id);
        if (prev && prev.size === st.size && prev.mtime === mtime) {
          if (prev.entries && now - mtime > KEEP_ENTRIES_MS) {
            prev.frozen = deriveState(prev.entries, { now, fileMtime: mtime });
            prev.entries = null;
          }
          continue;
        }
        this.cache.set(id, this.load(id, slug, file, st.size, mtime, now, prev, st.birthtimeMs));
      }
    }
    for (const id of [...this.cache.keys()]) if (!seen.has(id)) this.cache.delete(id);
    const list = [];
    for (const c of this.cache.values()) list.push(this.toInfo(c, now));
    list.sort((a, b) => b.lastActivity - a.lastActivity);
    const json = JSON.stringify(list);
    if (json !== this.snapshotJson) {
      this.snapshot = list;
      this.snapshotJson = json;
      this.emit("change", list);
    }
  }
  load(id, slug, file, size, mtime, now, prev, birth = 0) {
    let bytes = TAIL_BYTES;
    let entries = [];
    for (; ; ) {
      const { lines, wholeFile } = readTailLines(file, bytes);
      entries = parseLines(lines);
      const hasTalk = entries.some((e) => e.type === "user" || e.type === "assistant");
      if (hasTalk || wholeFile || bytes >= TAIL_BYTES_MAX) break;
      bytes *= 4;
    }
    const hints = collectTitleHints(entries);
    if (!hints.customTitle && !hints.aiTitle && !hints.agentName) {
      hints.firstUserText = prev?.hints.firstUserText ?? collectTitleHints(parseLines(readHeadLines(file, HEAD_BYTES))).firstUserText ?? hints.firstUserText;
    }
    const keep = now - mtime <= KEEP_ENTRIES_MS;
    const model = ultimoModelo(entries) ?? prev?.model;
    return {
      ...model ? { model } : {},
      id,
      slug,
      file,
      size,
      mtime,
      birth: prev?.birth || birth || 0,
      hints,
      entries: keep ? entries : null,
      frozen: keep ? null : deriveState(entries, { now, fileMtime: mtime })
    };
  }
  toInfo(c, now) {
    const d = this.desktop.get(c.id);
    const derived = c.entries ? deriveState(c.entries, { now, fileMtime: c.mtime }) : c.frozen;
    let { state, reason } = derived;
    if (d?.awaitingPerson && state !== "DUVIDA") {
      state = "DUVIDA";
      reason = "o app avisa que ela espera por voc\xEA";
    }
    const subagents = c.entries && now - c.mtime < SUBAGENT_SCAN_MS ? this.resolveSubagents(c, derived.subagents, now) : c.entries ? derived.subagents : [];
    const h = c.hints;
    let title = d?.title?.trim();
    let titleSource = "desktop";
    if (!title && h.customTitle) [title, titleSource] = [h.customTitle, "custom-title"];
    if (!title && h.agentName) [title, titleSource] = [h.agentName, "agent-name"];
    if (!title && h.aiTitle) [title, titleSource] = [h.aiTitle, "ai-title"];
    if (!title && (h.firstUserText || h.lastPrompt)) [title, titleSource] = [snippet(h.firstUserText || h.lastPrompt, 48), "primeira-mensagem"];
    if (!title) [title, titleSource] = [`Sess\xE3o ${c.id.slice(0, 8)}`, "id"];
    return {
      id: c.id,
      projectSlug: c.slug,
      cwd: h.cwd,
      gitBranch: h.gitBranch,
      title,
      titleSource,
      state,
      stateReason: reason,
      lastActivity: Math.round(derived.lastActivity || c.mtime),
      subagents,
      desktopSessionId: d?.desktopSessionId,
      archived: d?.archived ?? false,
      costume: autoCostume(c.id, title, h.cwd ?? c.slug),
      ...derived.openQuestions ? { openQuestions: derived.openQuestions } : {},
      ...derived.activity ? { activity: derived.activity } : {},
      filesTouched: derived.filesTouched ?? [],
      ...derived.ultimaRespostaEm ? { ultimaRespostaEm: Math.round(derived.ultimaRespostaEm) } : {},
      ...derived.navegador ? { navegador: { tipo: derived.navegador.tipo, em: Math.round(derived.navegador.em), ...derived.navegador.fechou ? { fechou: true } : {} } } : {},
      ...c.model ? { modelo: c.model } : {},
      ...derived.festa ? { festa: { tipo: derived.festa.tipo, em: Math.round(derived.festa.em) } } : {},
      ...derived.tropeco ? { tropeco: { em: Math.round(derived.tropeco.em) } } : {}
    };
  }
  /** Liga cada subagente ao seu transcript e acrescenta os que estão sendo escritos agora. */
  resolveSubagents(c, fromParent, now) {
    const files = this.subagentFiles(c);
    if (!files.length) return fromParent;
    const byTool = new Map(files.filter((f) => f.toolUseId).map((f) => [f.toolUseId, f]));
    const byAgent = new Map(files.map((f) => [f.agentId, f]));
    const out = [];
    const used = /* @__PURE__ */ new Set();
    for (const s of fromParent) {
      const f = s.agentId && byAgent.get(s.agentId) || byTool.get(s.toolUseId);
      if (f && s.background && now - f.mtime > SUBAGENT_SILENT_MS) continue;
      if (f) used.add(f.agentId);
      out.push({ ...s, agentId: f?.agentId ?? s.agentId });
    }
    for (const f of files) {
      if (used.has(f.agentId) || now - f.mtime > SUBAGENT_FRESH_MS) continue;
      if (f.toolUseId && this.parentMentions(c, f.toolUseId)) continue;
      out.push({ toolUseId: f.toolUseId ?? `arquivo:${f.agentId}`, agentId: f.agentId, description: f.description ?? "subagente", agentType: f.agentType, background: true });
    }
    return out;
  }
  parentMentions(c, toolUseId) {
    return !!c.entries?.some(
      (e) => (e.type === "user" || e.type === "queue-operation") && JSON.stringify(e.raw.message?.content ?? e.raw.content ?? "").includes(toolUseId) && !JSON.stringify(e.raw.toolUseResult ?? {}).includes("async_launched")
    );
  }
  metaCache = /* @__PURE__ */ new Map();
  /** O .meta.json não muda depois de criado; lemos uma vez só. */
  readMeta(p) {
    if (!this.metaCache.has(p)) {
      const m = readJson(p);
      if (m === null) return null;
      this.metaCache.set(p, m);
    }
    return this.metaCache.get(p);
  }
  subagentFiles(c) {
    const root = join2(PROJECTS_DIR, c.slug, c.id, "subagents");
    if (!isDir(root)) return [];
    const out = [];
    const walk = (dir, depth) => {
      for (const name of safeReaddir(dir)) {
        const p = join2(dir, name);
        if (name.endsWith(".jsonl") && name.startsWith("agent-")) {
          const st = safeStat(p);
          if (!st) continue;
          const agentId = name.slice(6, -6);
          const meta = this.readMeta(p.slice(0, -6) + ".meta.json");
          out.push({
            agentId,
            file: p,
            mtime: st.mtimeMs,
            toolUseId: typeof meta?.toolUseId === "string" ? meta.toolUseId : void 0,
            description: typeof meta?.description === "string" ? meta.description : void 0,
            agentType: typeof meta?.agentType === "string" ? meta.agentType : void 0
          });
        } else if (depth < 3 && !name.includes(".") && isDir(p)) {
          walk(p, depth + 1);
        }
      }
    };
    walk(root, 0);
    return out;
  }
  loadDesktopIndex() {
    const seen = /* @__PURE__ */ new Set();
    for (const root of desktopSessionRoots()) {
      for (const account of safeReaddir(root)) {
        const accDir = join2(root, account);
        if (!isDir(accDir)) continue;
        for (const org of safeReaddir(accDir)) {
          const orgDir = join2(accDir, org);
          if (!isDir(orgDir)) continue;
          for (const name of safeReaddir(orgDir)) {
            if (!/^local_.+\.json$/.test(name)) continue;
            const p = join2(orgDir, name);
            const st = safeStat(p);
            if (!st) continue;
            seen.add(p);
            const prev = this.desktopFiles.get(p);
            if (prev && prev.mtime === st.mtimeMs) continue;
            const o = readJson(p);
            const cli = typeof o?.cliSessionId === "string" ? o.cliSessionId : void 0;
            const info = o && cli ? {
              desktopSessionId: typeof o.sessionId === "string" ? o.sessionId : `local_${cli}`,
              title: typeof o.title === "string" ? o.title : void 0,
              archived: o.isArchived === true,
              lastActivityAt: typeof o.lastActivityAt === "number" ? o.lastActivityAt : void 0,
              awaitingPerson: o.interruptedAwaitingPerson === true
            } : void 0;
            this.desktopFiles.set(p, { mtime: st.mtimeMs, cli, info });
          }
        }
      }
    }
    for (const p of [...this.desktopFiles.keys()]) if (!seen.has(p)) this.desktopFiles.delete(p);
    this.desktop.clear();
    for (const { cli, info } of this.desktopFiles.values()) if (cli && info) this.desktop.set(cli, info);
  }
  /** Últimas mensagens da sessão (ou de um subagente dela). */
  getMessages(id, agentId) {
    if (!UUID.test(id)) return null;
    const c = this.cache.get(id);
    if (!c) return null;
    let file = c.file;
    if (agentId) {
      if (!AGENT_ID.test(agentId)) return null;
      const f = this.subagentFiles(c).find((s) => s.agentId === agentId);
      if (!f) return null;
      file = f.file;
    }
    const { lines } = readTailLines(file, MESSAGES_TAIL_BYTES);
    return extractMessages(parseLines(lines), 50);
  }
  entriesRead = /* @__PURE__ */ new Map();
  /**
   * O final do transcript, para ver o que aconteceu com os anexos: o que já está em memória ou, numa
   * sessão quieta há horas, os últimos 2 MB (relidos só se o arquivo mudar).
   */
  getEntries(id) {
    const c = this.cache.get(id);
    if (!c) return null;
    if (c.entries) return c.entries;
    const hit = this.entriesRead.get(id);
    if (hit && hit.size === c.size && hit.mtime === c.mtime) return hit.entries;
    const entries = parseLines(readTailLines(c.file, MESSAGES_TAIL_BYTES).lines);
    this.entriesRead.set(id, { size: c.size, mtime: c.mtime, entries });
    return entries;
  }
  has(id) {
    return this.cache.has(id);
  }
  /** Quando o transcript da sessão foi criado (ms), se o disco informa. */
  criadaEm(id) {
    return this.cache.get(id)?.birth || void 0;
  }
  /** O transcript da sessão e os de todos os subagentes dela (para o consumo de tokens). */
  arquivosDeUso(id) {
    const c = this.cache.get(id);
    if (!c) return null;
    return {
      principal: c.file,
      subagentes: this.subagentFiles(c).map((f) => ({ agentId: f.agentId, file: f.file, description: f.description, agentType: f.agentType }))
    };
  }
};

// server/config.ts
import { readFileSync as readFileSync3, writeFileSync as writeFileSync2, renameSync, mkdirSync as mkdirSync2 } from "node:fs";
import { dirname, join as join4 } from "node:path";
import { fileURLToPath } from "node:url";

// server/token.ts
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync as readFileSync2, writeFileSync, chmodSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join3 } from "node:path";
var TOKEN_DIR = process.env.SALA_HOME || join3(homedir2(), ".sala-dos-claudinhos");
var TOKEN_FILE = join3(TOKEN_DIR, "token");
function ensureToken(file = TOKEN_FILE) {
  try {
    const t2 = readFileSync2(file, "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(t2)) return t2;
  } catch {
  }
  const t = randomBytes(32).toString("hex");
  mkdirSync(join3(file, ".."), { recursive: true, mode: 448 });
  writeFileSync(file, t + "\n", { encoding: "utf8", mode: 384 });
  try {
    chmodSync(file, 384);
  } catch {
  }
  return t;
}

// server/versao.ts
var EMPACOTADO = true;
var VERSAO = true ? "0.3.0" : doPackageJson();

// server/config.ts
var CONFIG_PATH = process.env.SALA_CONFIG || (EMPACOTADO ? join4(TOKEN_DIR, "config.json") : fileURLToPath(new URL("../config.local.json", import.meta.url)));
var UUID2 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function num(v, def, min, max) {
  const n = typeof v === "number" && Number.isFinite(v) ? v : def;
  return Math.min(max, Math.max(min, n));
}
function sanitizeConfig(input) {
  const o = input && typeof input === "object" ? input : {};
  const sessions = {};
  const raw = o.sessions && typeof o.sessions === "object" ? o.sessions : {};
  for (const [id, v] of Object.entries(raw)) {
    if (!UUID2.test(id) || !v || typeof v !== "object") continue;
    const s = v;
    const out = {};
    if (typeof s.visible === "boolean") out.visible = s.visible;
    if (typeof s.label === "string" && s.label.trim()) out.label = s.label.trim().slice(0, 60);
    if (isCostume(s.costume)) out.costume = s.costume;
    if (Object.keys(out).length) sessions[id] = out;
  }
  return {
    onlyRecent: typeof o.onlyRecent === "boolean" ? o.onlyRecent : DEFAULT_CONFIG.onlyRecent,
    hoursWindow: num(o.hoursWindow, DEFAULT_CONFIG.hoursWindow, 1, 24 * 30),
    maxAvatars: Math.round(num(o.maxAvatars, DEFAULT_CONFIG.maxAvatars, 1, 30)),
    sound: typeof o.sound === "boolean" ? o.sound : DEFAULT_CONFIG.sound,
    sessions
  };
}
function loadConfig() {
  try {
    return sanitizeConfig(JSON.parse(readFileSync3(CONFIG_PATH, "utf8")));
  } catch {
    return sanitizeConfig({});
  }
}
function saveConfig(cfg) {
  mkdirSync2(dirname(CONFIG_PATH), { recursive: true });
  const tmp = CONFIG_PATH + ".tmp";
  writeFileSync2(tmp, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  renameSync(tmp, CONFIG_PATH);
}

// server/ponte.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// server/security.ts
import { timingSafeEqual } from "node:crypto";
var CUSTOM_HEADER = "x-sala";
var TOKEN_HEADER = "x-sala-token";
var MAX_REPLY_CHARS = 8e3;
function header(req, name) {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}
function ownOrigins(port) {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`];
}
function hostAllowed(host, port) {
  if (!host) return false;
  const h = host.toLowerCase();
  return ownOrigins(port).some((o) => o.slice(7) === h);
}
function tokensEqual(given, expected) {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function checkRequest(req, port, token) {
  if (!hostAllowed(header(req, "host"), port)) return { status: 403, erro: "host n\xE3o permitido" };
  const origins = ownOrigins(port);
  const origin = header(req, "origin");
  if (origin !== void 0 && !origins.includes(origin.toLowerCase())) return { status: 403, erro: "origem n\xE3o permitida" };
  const referer = header(req, "referer");
  if (referer !== void 0 && !origins.some((o) => referer.toLowerCase().startsWith(o + "/"))) {
    return { status: 403, erro: "referer n\xE3o permitido" };
  }
  const method = req.method.toUpperCase();
  if (method === "OPTIONS") return { status: 403, erro: "sem CORS por aqui" };
  const writes = method !== "GET" && method !== "HEAD";
  const ponte = req.path.startsWith("/api/ponte/");
  if ((writes || ponte) && header(req, CUSTOM_HEADER) !== "1") return { status: 403, erro: "cabe\xE7alho x-sala ausente" };
  if (writes && !(header(req, "content-type") || "").toLowerCase().startsWith("application/json")) {
    return { status: 415, erro: "use application/json" };
  }
  if (ponte && !tokensEqual(header(req, TOKEN_HEADER), token)) return { status: 401, erro: "token inv\xE1lido" };
  return null;
}

// server/pergunta.ts
var MAX_QUESTIONS = 4;
var MAX_OPTIONS = 6;
var MAX_QUESTION_CHARS = 2e3;
var MAX_HEADER_CHARS = 40;
var MAX_LABEL_CHARS = 300;
var MAX_DESCRIPTION_CHARS = 2e3;
var MAX_OTHER_CHARS = 2e3;
var MULTI_SEPARATOR = ", ";
var TOOL_USE_ID = /^[A-Za-z0-9_-]{1,100}$/;
function validToolUseId(v) {
  return typeof v === "string" && TOOL_USE_ID.test(v);
}
function str(v, max, required = true) {
  if (v === void 0 || v === null) return required ? null : void 0;
  if (typeof v !== "string") return null;
  if (v.length > max) return null;
  if (required && !v.trim()) return null;
  return v;
}
function parseQuestions(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_QUESTIONS) return null;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of v) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const q = raw;
    const question = str(q.question, MAX_QUESTION_CHARS);
    const header2 = str(q.header, MAX_HEADER_CHARS, false);
    if (!question || header2 === null) return null;
    if (seen.has(question)) return null;
    seen.add(question);
    if (q.multiSelect !== void 0 && typeof q.multiSelect !== "boolean") return null;
    const optsRaw = q.options === void 0 ? [] : q.options;
    if (!Array.isArray(optsRaw) || optsRaw.length > MAX_OPTIONS) return null;
    const options = [];
    const labels = /* @__PURE__ */ new Set();
    for (const o of optsRaw) {
      if (!o || typeof o !== "object" || Array.isArray(o)) return null;
      const opt = o;
      const label = str(opt.label, MAX_LABEL_CHARS);
      const description = str(opt.description, MAX_DESCRIPTION_CHARS, false);
      if (!label || description === null || labels.has(label)) return null;
      labels.add(label);
      options.push(description ? { label, description } : { label });
    }
    out.push({ question, header: header2 ?? "", multiSelect: q.multiSelect === true, options });
  }
  return out;
}
function buildAnswers(questions, given) {
  if (!Array.isArray(given) || given.length !== questions.length) return { ok: false, erro: "responda todas as perguntas" };
  const answers = {};
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const a = given[i];
    if (!a || typeof a !== "object" || Array.isArray(a)) return { ok: false, erro: "resposta fora do formato" };
    const escolhas = a.escolhas ?? [];
    if (!Array.isArray(escolhas) || escolhas.some((x) => typeof x !== "string")) return { ok: false, erro: "resposta fora do formato" };
    if (a.outro !== void 0 && typeof a.outro !== "string") return { ok: false, erro: "resposta fora do formato" };
    const outro = typeof a.outro === "string" ? a.outro.trim() : "";
    if (outro.length > MAX_OTHER_CHARS) return { ok: false, erro: `"Outro" maior que ${MAX_OTHER_CHARS} caracteres` };
    const labels = q.options.map((o) => o.label);
    const picked = /* @__PURE__ */ new Set();
    for (const e of escolhas) {
      if (!labels.includes(e)) return { ok: false, erro: "escolha fora das op\xE7\xF5es" };
      if (picked.has(e)) return { ok: false, erro: "escolha repetida" };
      picked.add(e);
    }
    const total = picked.size + (outro ? 1 : 0);
    if (total === 0) return { ok: false, erro: "responda todas as perguntas" };
    if (!q.multiSelect && total > 1) return { ok: false, erro: "essa pergunta aceita uma resposta s\xF3" };
    const parts = labels.filter((l) => picked.has(l));
    if (outro) parts.push(outro);
    answers[q.question] = parts.join(MULTI_SEPARATOR);
  }
  return { ok: true, answers };
}

// server/anexos.ts
import { randomUUID } from "node:crypto";
import { mkdirSync as mkdirSync3, readdirSync as readdirSync2, realpathSync, rmdirSync, statSync as statSync2, unlinkSync, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname2, join as join5, resolve } from "node:path";

// shared/anexos-tipos.ts
var MB = 1024 * 1024;
var MAX_FILE_BYTES = 10 * MB;
var MAX_MEDIA_BYTES = 25 * MB;
var TIPOS_ANEXO = {
  png: { mime: "image/png", familia: "imagem" },
  jpg: { mime: "image/jpeg", familia: "imagem" },
  jpeg: { mime: "image/jpeg", familia: "imagem" },
  webp: { mime: "image/webp", familia: "imagem" },
  gif: { mime: "image/gif", familia: "imagem" },
  bmp: { mime: "image/bmp", familia: "imagem-convertida" },
  heic: { mime: "image/heic", familia: "imagem-convertida" },
  svg: { mime: "image/svg+xml", familia: "svg" },
  pdf: { mime: "application/pdf", familia: "pdf" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", familia: "office" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", familia: "office" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", familia: "office" },
  txt: { mime: "text/plain", familia: "texto" },
  md: { mime: "text/markdown", familia: "texto" },
  csv: { mime: "text/csv", familia: "texto" },
  json: { mime: "application/json", familia: "texto" },
  log: { mime: "text/plain", familia: "texto" },
  ts: { mime: "text/plain", familia: "codigo" },
  tsx: { mime: "text/plain", familia: "codigo" },
  js: { mime: "text/javascript", familia: "codigo" },
  mjs: { mime: "text/javascript", familia: "codigo" },
  py: { mime: "text/x-python", familia: "codigo" },
  sql: { mime: "application/sql", familia: "codigo" },
  xml: { mime: "application/xml", familia: "codigo" },
  yaml: { mime: "application/yaml", familia: "codigo" },
  yml: { mime: "application/yaml", familia: "codigo" },
  html: { mime: "text/html", familia: "codigo" },
  css: { mime: "text/css", familia: "codigo" },
  zip: { mime: "application/zip", familia: "zip" },
  mp3: { mime: "audio/mpeg", familia: "audio" },
  m4a: { mime: "audio/mp4", familia: "audio" },
  wav: { mime: "audio/wav", familia: "audio" },
  mp4: { mime: "video/mp4", familia: "video" },
  webm: { mime: "video/webm", familia: "video" }
};
var EXTENSOES = Object.keys(TIPOS_ANEXO);
function tetoDe(familia) {
  return familia === "audio" || familia === "video" ? MAX_MEDIA_BYTES : MAX_FILE_BYTES;
}
var IMAGEM_SEGURA = /* @__PURE__ */ new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
var KEEP_MS = 7 * 24 * 60 * 60 * 1e3;

// server/anexos.ts
var MAX_FILES_PER_REPLY = 5;
var MAX_PENDING_UPLOADS = 20;
var MAX_NAME = 120;
var MAX_ANY_BYTES = Math.max(MAX_FILE_BYTES, MAX_MEDIA_BYTES);
var ALLOWED = TIPOS_ANEXO;
function safeName(raw) {
  if (typeof raw !== "string") return null;
  const base = raw.split(/[\\/]/).pop() ?? "";
  let name = base.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._ ()-]+/g, "_").replace(/\.{2,}/g, ".").replace(/^[\s.]+|[\s.]+$/g, "").replace(/\s+/g, " ");
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  if (!ALLOWED[ext]) return null;
  let stem = name.slice(0, dot);
  if (stem.length + ext.length + 1 > MAX_NAME) stem = stem.slice(0, MAX_NAME - ext.length - 1).replace(/[\s.]+$/, "");
  if (!stem) return null;
  name = `${stem}.${ext}`;
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) name = `_${name}`;
  return name;
}
function startsWith(buf, bytes, at = 0) {
  return bytes.every((b, i) => buf[at + i] === b);
}
var latin = (buf, a, b) => buf.subarray(a, b).toString("latin1");
var HEIC_BRANDS = /* @__PURE__ */ new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);
function ftypBrand(buf) {
  return buf.length >= 12 && latin(buf, 4, 8) === "ftyp" ? latin(buf, 8, 12).toLowerCase() : null;
}
function isZip(buf) {
  return startsWith(buf, [80, 75, 3, 4]) || startsWith(buf, [80, 75, 5, 6]);
}
function isUtf8Text(buf) {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}
function isOffice(buf, folder) {
  if (!startsWith(buf, [80, 75, 3, 4])) return false;
  const names = buf.toString("latin1");
  return names.includes("[Content_Types].xml") && names.includes(folder);
}
function contentMatches(ext, buf) {
  switch (ext) {
    case "png":
      return startsWith(buf, [137, 80, 78, 71, 13, 10, 26, 10]);
    case "jpg":
    case "jpeg":
      return startsWith(buf, [255, 216, 255]);
    case "gif":
      return latin(buf, 0, 6) === "GIF87a" || latin(buf, 0, 6) === "GIF89a";
    case "webp":
      return latin(buf, 0, 4) === "RIFF" && latin(buf, 8, 12) === "WEBP";
    case "bmp":
      return latin(buf, 0, 2) === "BM" && buf.length > 26;
    case "heic": {
      const brand = ftypBrand(buf);
      return brand !== null && HEIC_BRANDS.has(brand);
    }
    case "svg":
      return isUtf8Text(buf) && /<svg[\s>]/i.test(buf.subarray(0, 64 * 1024).toString("utf8"));
    case "pdf":
      return latin(buf, 0, 5) === "%PDF-";
    case "zip":
      return isZip(buf);
    case "docx":
      return isOffice(buf, "word/");
    case "xlsx":
      return isOffice(buf, "xl/");
    case "pptx":
      return isOffice(buf, "ppt/");
    case "mp3":
      return latin(buf, 0, 3) === "ID3" || buf[0] === 255 && ((buf[1] ?? 0) & 224) === 224;
    case "wav":
      return latin(buf, 0, 4) === "RIFF" && latin(buf, 8, 12) === "WAVE";
    case "m4a":
    case "mp4": {
      const brand = ftypBrand(buf);
      return brand !== null && !HEIC_BRANDS.has(brand);
    }
    case "webm":
      return startsWith(buf, [26, 69, 223, 163]);
    default:
      return isUtf8Text(buf);
  }
}
var BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
function saveAttachment(dir, sessionId, nome, tipo, base64) {
  const name = safeName(nome);
  if (!name) return { ok: false, status: 400, erro: "tipo de arquivo n\xE3o aceito (imagens, pdf, office, texto, c\xF3digo, \xE1udio, v\xEDdeo ou zip)" };
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const allowed = ALLOWED[ext];
  if (tipo !== void 0 && tipo !== "" && tipo !== allowed.mime) {
    const t = typeof tipo === "string" ? tipo.toLowerCase() : "";
    const textual = allowed.familia === "texto" || allowed.familia === "codigo";
    const textOk = textual && /^(text\/[a-z0-9.+-]+|application\/(json|octet-stream|xml|sql|yaml|x-yaml|javascript|x-javascript|x-python|typescript|x-typescript))$/.test(t);
    const zipOk = ext === "zip" && /^application\/(x-zip-compressed|x-zip|octet-stream)$/.test(t);
    const binOk = allowed.familia !== "imagem" && t === "application/octet-stream";
    const mediaOk = ext === "wav" && /^audio\/(x-wav|wave|vnd\.wave)$/.test(t) || ext === "m4a" && /^audio\/(x-m4a|m4a)$/.test(t) || ext === "mp3" && t === "audio/mp3" || ext === "bmp" && t === "image/x-ms-bmp" || ext === "heic" && t === "image/heif";
    if (!textOk && !zipOk && !binOk && !mediaOk) return { ok: false, status: 415, erro: "o tipo do arquivo n\xE3o bate com a extens\xE3o" };
  }
  if (typeof base64 !== "string" || !base64 || base64.length % 4 !== 0 || !BASE64.test(base64)) {
    return { ok: false, status: 400, erro: "arquivo fora do formato" };
  }
  const teto = tetoDe(allowed.familia);
  const tooBig = { ok: false, status: 413, erro: `arquivo maior que ${Math.round(teto / 1024 / 1024)} MB` };
  if (base64.length / 4 * 3 > teto + 3) return tooBig;
  const buf = Buffer.from(base64, "base64");
  if (buf.length === 0) return { ok: false, status: 400, erro: "arquivo vazio" };
  if (buf.length > teto) return tooBig;
  if (!contentMatches(ext, buf)) return { ok: false, status: 415, erro: "o conte\xFAdo do arquivo n\xE3o bate com a extens\xE3o" };
  const id = randomUUID();
  const folder = join5(dir, sessionId.toLowerCase());
  mkdirSync3(folder, { recursive: true, mode: 448 });
  const caminho = join5(folder, `${id}-${name}`);
  writeFileSync3(caminho, buf, { mode: 384, flag: "wx" });
  return { ok: true, anexo: { id, nome: name, caminho, tamanho: buf.length, tipo: allowed.mime, criadoEm: Date.now() } };
}
function purgeAttachments(dir, now = Date.now(), keepMs = KEEP_MS) {
  let removed = 0;
  let sessions;
  try {
    sessions = readdirSync2(dir);
  } catch {
    return 0;
  }
  for (const s of sessions) {
    const folder = join5(dir, s);
    let files;
    try {
      if (!statSync2(folder).isDirectory()) continue;
      files = readdirSync2(folder);
    } catch {
      continue;
    }
    for (const f of files) {
      const file = join5(folder, f);
      try {
        const st = statSync2(file);
        if (st.isFile() && now - st.mtimeMs > keepMs) {
          unlinkSync(file);
          removed++;
        }
      } catch {
      }
    }
    try {
      if (readdirSync2(folder).length === 0) rmdirSync(folder);
    } catch {
    }
  }
  return removed;
}
function arquivoDoAnexo(dir, sessionId, anexo) {
  const name = safeName(anexo.nome);
  if (!name || name !== anexo.nome || !/^[0-9a-f-]{36}$/i.test(anexo.id)) return null;
  const folder = resolve(dir, sessionId.toLowerCase());
  const expected = join5(folder, `${anexo.id}-${name}`);
  const given = resolve(anexo.caminho);
  if (given.toLowerCase() !== expected.toLowerCase() || dirname2(given).toLowerCase() !== folder.toLowerCase()) return null;
  let real;
  let size;
  try {
    real = realpathSync(given);
    const st = statSync2(real);
    if (!st.isFile()) return null;
    size = st.size;
  } catch {
    return null;
  }
  if (dirname2(real).toLowerCase() !== realpathSync(folder).toLowerCase()) return null;
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  const inline = IMAGEM_SEGURA.has(ext);
  const ascii = name.replace(/[^A-Za-z0-9._ ()-]/g, "_");
  return {
    caminho: real,
    tamanho: size,
    headers: {
      "content-type": inline ? ALLOWED[ext].mime : "application/octet-stream",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"`,
      "content-length": String(size),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin"
    }
  };
}

// server/escolha.ts
import { readdirSync as readdirSync4, readFileSync as readFileSync5 } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { join as join7 } from "node:path";

// server/comandos.ts
import { readdirSync as readdirSync3, readFileSync as readFileSync4 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join6 } from "node:path";
var MAX_COMANDOS = 300;
var MAX_DESC = 200;
var NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,99}$/;
var SOURCES = /* @__PURE__ */ new Set(["plugin", "user", "mcp"]);
var USER_SKILLS_DIR = join6(homedir3(), ".claude", "skills");
function parseComandos(v) {
  if (!Array.isArray(v) || v.length > MAX_COMANDOS) return null;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of v) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const c = raw;
    if (typeof c.name !== "string" || !NAME.test(c.name)) return null;
    if (typeof c.description !== "string" || typeof c.source !== "string" || !SOURCES.has(c.source)) return null;
    if (seen.has(c.name)) continue;
    seen.add(c.name);
    out.push({ name: c.name, description: c.description.slice(0, MAX_DESC), source: c.source });
  }
  return out;
}
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const out = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = /^(name|description):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2].trim();
    if (value === "|" || value === ">" || value === "|-" || value === ">-" || value === "") {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      value = block.join(" ");
    }
    out[kv[1]] = value.replace(/^(["'])([\s\S]*)\1$/, "$2");
  }
  return out;
}
function readUserSkills(dir = USER_SKILLS_DIR) {
  let entries;
  try {
    entries = readdirSync3(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries.sort()) {
    let text;
    try {
      text = readFileSync4(join6(dir, e, "SKILL.md"), "utf8").slice(0, 16 * 1024);
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text);
    const name = fm.name && NAME.test(fm.name) ? fm.name : NAME.test(e) ? e : null;
    if (!name) continue;
    out.push({ name, description: (fm.description ?? "").slice(0, MAX_DESC), source: "disco" });
    if (out.length >= MAX_COMANDOS) break;
  }
  return out;
}

// server/escolha.ts
var MODELOS = ["padrao", "opus", "sonnet", "haiku", "fable"];
var ESFORCOS = ["low", "medium", "high", "xhigh", "max"];
var AGENT_NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,99}$/;
var MODEL_TEXT = /^[A-Za-z0-9._:@\[\]-]{1,100}$/;
var MAX_AGENTES = 200;
var MAX_DESC2 = 300;
function parseEscolha(v) {
  if (v === void 0 || v === null) return void 0;
  if (typeof v !== "object" || Array.isArray(v)) return null;
  const o = v;
  for (const k of Object.keys(o)) if (!["modelo", "esforco", "fixar", "agente"].includes(k)) return null;
  const out = {};
  if (o.modelo !== void 0) {
    if (!MODELOS.includes(o.modelo)) return null;
    out.modelo = o.modelo;
  }
  if (o.esforco !== void 0) {
    if (!ESFORCOS.includes(o.esforco)) return null;
    out.esforco = o.esforco;
  }
  if (o.fixar !== void 0) {
    if (typeof o.fixar !== "boolean") return null;
    if (o.fixar) out.fixar = true;
  }
  if (o.agente !== void 0) {
    if (typeof o.agente !== "string" || !AGENT_NAME.test(o.agente)) return null;
    out.agente = o.agente;
  }
  if (out.modelo === "padrao" && !out.fixar) delete out.modelo;
  return Object.keys(out).length ? out : void 0;
}
function parseModeloDaSessao(atual2, fixo, esforcoFixo) {
  const out = {};
  if (atual2 && MODEL_TEXT.test(atual2)) out.atual = atual2;
  if (fixo && MODELOS.includes(fixo) && fixo !== "padrao") out.fixo = fixo;
  if (esforcoFixo && ESFORCOS.includes(esforcoFixo)) out.esforcoFixo = esforcoFixo;
  return atual2 !== null || fixo !== null ? out : void 0;
}
function parseAgentes(v) {
  if (!Array.isArray(v) || v.length > MAX_AGENTES) return null;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of v) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const a = raw;
    if (typeof a.name !== "string" || !AGENT_NAME.test(a.name)) return null;
    if (typeof a.description !== "string" || typeof a.source !== "string" || a.source.length > 40) return null;
    if (seen.has(a.name)) continue;
    seen.add(a.name);
    out.push({ name: a.name, description: a.description.slice(0, MAX_DESC2), source: a.source.replace(/[^A-Za-z0-9_-]/g, "") || "outro" });
  }
  return out;
}
var USER_AGENTS_DIR = join7(homedir4(), ".claude", "agents");
function readUserAgents(dir = USER_AGENTS_DIR) {
  let entries;
  try {
    entries = readdirSync4(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const f of entries.sort()) {
    if (!f.toLowerCase().endsWith(".md")) continue;
    let text;
    try {
      text = readFileSync5(join7(dir, f), "utf8").slice(0, 16 * 1024);
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text);
    const stem = f.slice(0, -3);
    const name = fm.name && AGENT_NAME.test(fm.name) ? fm.name : AGENT_NAME.test(stem) ? stem : null;
    if (!name || out.some((a) => a.name === name)) continue;
    out.push({ name, description: (fm.description ?? "").slice(0, MAX_DESC2), source: "disco" });
    if (out.length >= MAX_AGENTES) break;
  }
  return out;
}

// server/medida.ts
var MAX_JANELAS = 6;
var MAX_AGENTES_MEDIDOS = 12;
var KIND = /^[a-z0-9_]{1,40}$/;
var MODEL = /^[A-Za-z0-9._:@\[\]-]{1,100}$/;
var AGENT_ID2 = /^[A-Za-z0-9_@.:-]{1,120}$/;
var ISO = /^\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:?\d{2})$/;
var num2 = (v, max = Number.MAX_SAFE_INTEGER) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
var curto = (v, max) => typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : void 0;
var pct1 = (n) => Math.round(n * 10) / 10;
function janela(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v;
  if (typeof o.kind !== "string" || !KIND.test(o.kind) || !num2(o.percentUsed, 1e4)) return null;
  if (o.resetsAt !== void 0 && (typeof o.resetsAt !== "string" || !ISO.test(o.resetsAt))) return null;
  return { kind: o.kind, percentUsed: pct1(o.percentUsed), ...o.resetsAt ? { resetsAt: o.resetsAt } : {} };
}
function agente(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v;
  if (typeof o.agentId !== "string" || !AGENT_ID2.test(o.agentId) || !num2(o.used) || !num2(o.measuredAt)) return null;
  if (o.model !== void 0 && (typeof o.model !== "string" || !MODEL.test(o.model))) return null;
  if (o.total !== void 0 && (!num2(o.total) || o.total === 0)) return null;
  const out = { agentId: o.agentId, used: Math.round(o.used), measuredAt: o.measuredAt };
  const descricao = curto(o.descricao, 120);
  const tipo = curto(o.tipo, 80);
  if (descricao) out.descricao = descricao;
  if (tipo) out.tipo = tipo;
  if (typeof o.model === "string") out.model = o.model;
  if (typeof o.total === "number") {
    out.total = Math.round(o.total);
    out.pct = pct1(Math.min(100, out.used / out.total * 100));
  }
  return out;
}
function parseMedida(b) {
  if (!Array.isArray(b.rateLimits) || b.rateLimits.length > MAX_JANELAS) return null;
  const rateLimits = [];
  for (const r of b.rateLimits) {
    const j = janela(r);
    if (!j) return null;
    rateLimits.push(j);
  }
  const c = b.context;
  if (!c || typeof c !== "object" || Array.isArray(c) || !num2(c.total) || c.total === 0) return null;
  if (c.used !== null && !num2(c.used)) return null;
  if (c.pct !== null && !num2(c.pct, 100)) return null;
  if (!num2(b.measuredAt)) return null;
  if (b.model !== void 0 && (typeof b.model !== "string" || !MODEL.test(b.model))) return null;
  let cost;
  if (b.cost !== void 0) {
    const k = b.cost;
    if (!k || typeof k !== "object" || !num2(k.usd, 1e7)) return null;
    cost = { usd: Math.round(k.usd * 1e4) / 1e4 };
  }
  let agentes;
  if (b.agentes !== void 0) {
    if (!Array.isArray(b.agentes) || b.agentes.length > MAX_AGENTES_MEDIDOS) return null;
    agentes = [];
    for (const a of b.agentes) {
      const ok = agente(a);
      if (!ok) return null;
      agentes.push(ok);
    }
  }
  return {
    rateLimits,
    context: { used: c.used === null ? null : Math.round(c.used), total: Math.round(c.total), pct: c.pct === null ? null : pct1(c.pct) },
    ...typeof b.model === "string" ? { model: b.model } : {},
    ...cost ? { cost } : {},
    measuredAt: b.measuredAt,
    ...agentes?.length ? { agentes } : {}
  };
}

// server/ponte.ts
var MAX_PENDING_PER_SESSION = 5;
var HISTORY_PER_SESSION = 20;
var CONNECTED_WINDOW_MS = 1e4;
var QUESTION_STALE_MS = 3e4;
var QUESTION_KEEP_CLOSED_MS = 10 * 6e4;
var BRIDGE_GRACE_MS = 10 * 6e4;
var DELIVERED_KEEP_MS = 60 * 6e4;
var STUCK_MS = 6e4;
var UUID3 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var Ponte = class _Ponte {
  replies = /* @__PURE__ */ new Map();
  lastSeen = /* @__PURE__ */ new Map();
  questions = /* @__PURE__ */ new Map();
  /** anexos enviados e ainda não usados numa resposta */
  uploads = /* @__PURE__ */ new Map();
  /** comandos e skills que o mod disse que a sessão tem */
  commands = /* @__PURE__ */ new Map();
  /** a sessão estava numa vez na última consulta do mod */
  busy = /* @__PURE__ */ new Map();
  /** agentes que a sessão oferece, segundo o mod */
  agents = /* @__PURE__ */ new Map();
  /** modelo da sessão e o fixado, segundo o mod */
  models = /* @__PURE__ */ new Map();
  /** a última medida do plano de cada sessão, segundo o mod */
  medidas = /* @__PURE__ */ new Map();
  now;
  /** Chamado a cada mudança na fila ou nas perguntas (o app grava em disco). */
  onChange = () => {
  };
  constructor(now = Date.now) {
    this.now = now;
  }
  changed() {
    try {
      this.onChange();
    } catch {
    }
  }
  /** O mod disse, ao consultar, se a sessão está no meio de uma vez. */
  setBusy(sessionId, ocupada) {
    this.busy.set(sessionId, ocupada);
  }
  /** Tira as entregues há mais de uma hora. true = mudou algo. */
  prune() {
    const now = this.now();
    let changed = false;
    for (const [id, list] of this.replies) {
      const keep = list.filter((r) => r.status !== "entregue" || now - (r.deliveredAt ?? r.createdAt) <= DELIVERED_KEEP_MS);
      if (keep.length !== list.length) {
        changed = true;
        if (keep.length) this.replies.set(id, keep);
        else this.replies.delete(id);
      }
    }
    return changed;
  }
  /** Fila (na fila + entregues da última hora) e perguntas ainda em aberto, para gravar. */
  saveState() {
    this.prune();
    const respostas = [];
    for (const list of this.replies.values()) respostas.push(...list.map((r) => ({ ...r })));
    const perguntas = {};
    for (const [id, q] of this.questions) if (q.status === "aberta" || q.status === "respondida") perguntas[id] = { ...q };
    const medidas = {};
    for (const [id, m] of this.medidas) medidas[id] = m;
    return { versao: 1, respostas, perguntas, ...this.medidas.size ? { medidas } : {} };
  }
  /** Recupera o que foi gravado. Qualquer item fora do formato é ignorado (o resto entra). */
  loadState(saved) {
    if (!saved || typeof saved !== "object") return;
    const o = saved;
    if (Array.isArray(o.respostas)) {
      for (const raw of o.respostas) {
        const r = validReply(raw);
        if (!r) continue;
        const list = this.replies.get(r.sessionId) ?? [];
        if (list.some((x) => x.id === r.id)) continue;
        list.push(r);
        this.replies.set(r.sessionId, list);
      }
      for (const list of this.replies.values()) list.sort((a, b) => a.createdAt - b.createdAt);
    }
    if (o.perguntas && typeof o.perguntas === "object" && !Array.isArray(o.perguntas)) {
      for (const [id, raw] of Object.entries(o.perguntas)) {
        const q = validQuestion(raw);
        if (_Ponte.validSessionId(id) && q && !this.questions.has(id)) this.questions.set(id, q);
      }
    }
    if (o.medidas && typeof o.medidas === "object" && !Array.isArray(o.medidas)) {
      for (const [id, raw] of Object.entries(o.medidas)) {
        if (!_Ponte.validSessionId(id) || this.medidas.has(id) || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const m = parseMedida(raw);
        if (m) this.medidas.set(id, m);
      }
    }
    this.prune();
  }
  /** O mod mandou uma medida nova. Uma mais antiga que a guardada é ignorada. */
  setMedida(sessionId, m) {
    const cur = this.medidas.get(sessionId);
    if (cur && cur.measuredAt > m.measuredAt) return false;
    this.medidas.set(sessionId, m);
    this.changed();
    return true;
  }
  medidaOf(sessionId) {
    return this.medidas.get(sessionId);
  }
  static validSessionId(id) {
    return typeof id === "string" && UUID3.test(id);
  }
  /** O mod se apresentou ou consultou a fila. */
  touch(sessionId) {
    this.lastSeen.set(sessionId, this.now());
  }
  /** Último contato do mod (registrar ou consultar), em ms. */
  lastContact(sessionId) {
    return this.lastSeen.get(sessionId);
  }
  /** O mod falou dentro do período de graça. */
  recent(sessionId, graceMs = BRIDGE_GRACE_MS) {
    const t = this.lastSeen.get(sessionId);
    return t !== void 0 && this.now() - t <= graceMs;
  }
  /** Contatos dentro do período de graça, para gravar em disco e sobreviver a um reinício. */
  contacts(graceMs = BRIDGE_GRACE_MS) {
    const out = {};
    for (const [id, t] of this.lastSeen) if (this.now() - t <= graceMs) out[id] = t;
    return out;
  }
  /** Recupera contatos gravados (só ids válidos, só o que ainda está no período de graça). */
  restore(saved, graceMs = BRIDGE_GRACE_MS) {
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    for (const [id, t] of Object.entries(saved)) {
      if (!_Ponte.validSessionId(id) || typeof t !== "number" || !Number.isFinite(t)) continue;
      if (t > this.now() || this.now() - t > graceMs) continue;
      if ((this.lastSeen.get(id) ?? 0) < t) this.lastSeen.set(id, t);
    }
  }
  connected(sessionId) {
    const t = this.lastSeen.get(sessionId);
    return t !== void 0 && this.now() - t <= CONNECTED_WINDOW_MS;
  }
  /** Um anexo foi gravado: fica esperando a resposta que o usar. */
  addUpload(sessionId, anexo) {
    const list = this.uploads.get(sessionId) ?? [];
    if (list.length >= MAX_PENDING_UPLOADS) return { ok: false, erro: `j\xE1 h\xE1 ${MAX_PENDING_UPLOADS} anexos esperando resposta nessa sess\xE3o` };
    list.push(anexo);
    this.uploads.set(sessionId, list);
    return { ok: true };
  }
  /** Há vaga para mais um anexo pendente? (conferido antes de gravar no disco) */
  canUpload(sessionId) {
    return (this.uploads.get(sessionId)?.length ?? 0) < MAX_PENDING_UPLOADS;
  }
  enqueue(sessionId, text, anexoIds = [], urgente = false, escolhaRaw = void 0) {
    const escolha = parseEscolha(escolhaRaw);
    if (escolha === null) return { ok: false, erro: "modelo, esfor\xE7o ou agente fora do formato" };
    if (typeof text !== "string") return { ok: false, erro: "escreva alguma coisa" };
    if (!Array.isArray(anexoIds) || anexoIds.some((x) => typeof x !== "string")) return { ok: false, erro: "anexos fora do formato" };
    if (anexoIds.length > MAX_FILES_PER_REPLY) return { ok: false, erro: `no m\xE1ximo ${MAX_FILES_PER_REPLY} anexos por resposta` };
    if (!text.trim() && !anexoIds.length && !escolha?.fixar) return { ok: false, erro: "escreva alguma coisa" };
    if (typeof urgente !== "boolean") return { ok: false, erro: "urgente fora do formato" };
    if (text.length > MAX_REPLY_CHARS) return { ok: false, erro: `resposta maior que ${MAX_REPLY_CHARS} caracteres` };
    const pendingUploads = this.uploads.get(sessionId) ?? [];
    const anexos = [];
    for (const id of new Set(anexoIds)) {
      const a = pendingUploads.find((u) => u.id === id);
      if (!a) return { ok: false, erro: "anexo n\xE3o encontrado; envie o arquivo de novo" };
      anexos.push(a);
    }
    const list = this.replies.get(sessionId) ?? [];
    if (list.filter((r) => r.status !== "entregue").length >= MAX_PENDING_PER_SESSION) {
      return { ok: false, erro: `j\xE1 h\xE1 ${MAX_PENDING_PER_SESSION} respostas esperando entrega nessa sess\xE3o` };
    }
    if (anexos.length) this.uploads.set(sessionId, pendingUploads.filter((u) => !anexos.includes(u)));
    const reply = {
      id: randomUUID2(),
      sessionId,
      text,
      status: "na-fila",
      createdAt: this.now(),
      ...anexos.length ? { anexos } : {},
      ...urgente ? { urgente: true } : {},
      ...escolha ? { escolha } : {}
    };
    list.push(reply);
    while (list.length > HISTORY_PER_SESSION) {
      const i = list.findIndex((r) => r.status === "entregue");
      if (i < 0) break;
      list.splice(i, 1);
    }
    this.replies.set(sessionId, list);
    this.changed();
    return { ok: true, reply };
  }
  /**
   * O que o mod ainda tem de entregar: na fila e aguardando a vez (para ele ver quando uma que
   * esperava vira urgente). Ele não entrega duas vezes: guarda os ids que já mandou.
   */
  pending(sessionId) {
    return (this.replies.get(sessionId) ?? []).filter((r) => r.status !== "entregue").map((r) => ({
      id: r.id,
      text: r.text,
      ...r.anexos ? { anexos: r.anexos.map((a) => ({ nome: a.nome, caminho: a.caminho })) } : {},
      ...r.urgente ? { urgente: true } : {},
      ...r.escolha ?? {}
    }));
  }
  /** O mod pegou a resposta, mas a vez dela ainda não começou. Idempotente; entregue fica entregue. */
  receive(sessionId, id) {
    const r = (this.replies.get(sessionId) ?? []).find((x) => x.id === id);
    if (!r) return false;
    if (r.status === "na-fila") {
      r.status = "aguardando";
      r.receivedAt = this.now();
      this.changed();
    }
    return true;
  }
  /** "Entregar agora" numa resposta que ainda não chegou ao Claude. Já entregue: 409. */
  urge(sessionId, id) {
    const r = (this.replies.get(sessionId) ?? []).find((x) => x.id === id);
    if (!r) return { ok: false, status: 404, erro: "resposta n\xE3o encontrada" };
    if (r.status === "entregue") return { ok: false, status: 409, erro: "essa resposta j\xE1 foi entregue" };
    if (!r.urgente) {
      r.urgente = true;
      this.changed();
    }
    return { ok: true, reply: r };
  }
  setCommands(sessionId, list) {
    this.commands.set(sessionId, list);
  }
  commandsOf(sessionId) {
    return this.commands.get(sessionId);
  }
  /** Um anexo desta sessão (numa resposta ou ainda esperando uma), pelo id. */
  attachmentOf(sessionId, anexoId) {
    if (typeof anexoId !== "string" || !UUID3.test(anexoId)) return void 0;
    for (const r of this.replies.get(sessionId) ?? []) {
      const a = r.anexos?.find((x) => x.id === anexoId);
      if (a) return a;
    }
    return this.uploads.get(sessionId)?.find((x) => x.id === anexoId);
  }
  setAgents(sessionId, list) {
    this.agents.set(sessionId, list);
  }
  agentsOf(sessionId) {
    return this.agents.get(sessionId);
  }
  /** O mod disse, ao consultar, o modelo da sessão e o que está fixado. */
  setModel(sessionId, m) {
    if (m) this.models.set(sessionId, m);
  }
  /** Confirmação do mod. Idempotente: confirmar de novo não muda nada. */
  ack(sessionId, id, como) {
    const r = (this.replies.get(sessionId) ?? []).find((x) => x.id === id);
    if (!r) return false;
    if (r.status !== "entregue") {
      r.status = "entregue";
      r.deliveredAt = this.now();
      if (como === "vez" || como === "no-meio") r.como = como;
      this.changed();
    }
    return true;
  }
  /**
   * O mod publicou uma pergunta. Uma por sessão: a nova toma o lugar da anterior. Publicar de novo
   * a mesma (o mod recarregou) mantém a resposta que a sala já tiver dado.
   */
  openQuestion(sessionId, toolUseId, questions) {
    const now = this.now();
    const cur = this.questions.get(sessionId);
    if (cur && cur.toolUseId === toolUseId && (cur.status === "aberta" || cur.status === "respondida")) {
      cur.lastPoll = now;
      return cur;
    }
    const q = { toolUseId, questions, status: "aberta", createdAt: now, lastPoll: now };
    this.questions.set(sessionId, q);
    this.changed();
    return q;
  }
  /** A pergunta como a sala deve vê-la: aberta só enquanto o mod continua perguntando. */
  question(sessionId) {
    const q = this.questions.get(sessionId);
    if (!q) return void 0;
    const now = this.now();
    const open = q.status === "aberta" || q.status === "respondida";
    if (open && now - q.lastPoll > QUESTION_STALE_MS) return void 0;
    if (!open && now - (q.answeredAt ?? q.createdAt) > QUESTION_KEEP_CLOSED_MS) return void 0;
    const { lastPoll: _l, ...out } = q;
    return out;
  }
  /**
   * O mod pergunta se a sala respondeu. `encerrada`: o servidor não conhece mais essa pergunta
   * (reiniciou, outra tomou o lugar, ou já acabou), e o mod fica só com o diálogo.
   */
  pollQuestion(sessionId, toolUseId) {
    const q = this.questions.get(sessionId);
    if (!q || q.toolUseId !== toolUseId || q.status !== "aberta" && q.status !== "respondida") return { encerrada: true };
    q.lastPoll = this.now();
    return q.status === "respondida" && q.answers ? { answers: q.answers } : {};
  }
  /** A sala responde. Só vale para a pergunta aberta dessa sessão, com o mod ainda esperando. */
  answerQuestion(sessionId, toolUseId, given) {
    const q = this.questions.get(sessionId);
    if (!q || q.toolUseId !== toolUseId || !this.question(sessionId)) return { ok: false, status: 404, erro: "essa pergunta n\xE3o est\xE1 mais aberta" };
    if (q.status !== "aberta") return { ok: false, status: 409, erro: "essa pergunta j\xE1 foi respondida" };
    const r = buildAnswers(q.questions, given);
    if (!r.ok) return { ok: false, status: 400, erro: r.erro };
    q.status = "respondida";
    q.answers = r.answers;
    q.answeredAt = this.now();
    this.changed();
    return { ok: true };
  }
  /** O mod diz como a pergunta acabou. */
  closeQuestion(sessionId, toolUseId, how) {
    const q = this.questions.get(sessionId);
    if (!q || q.toolUseId !== toolUseId) return false;
    if (q.status !== "aberta" && q.status !== "respondida") return true;
    if (how === "sala" && q.status === "respondida") q.status = "entregue";
    else if (how === "app") {
      q.status = "respondida-no-app";
      delete q.answers;
    } else {
      q.status = "cancelada";
      delete q.answers;
    }
    q.answeredAt = this.now();
    this.changed();
    return true;
  }
  status(sessionId) {
    const pergunta = this.question(sessionId);
    const conectada = this.connected(sessionId);
    const now = this.now();
    const ocupada = this.busy.get(sessionId);
    return {
      conectada,
      ...conectada && ocupada !== void 0 ? { ocupada } : {},
      ultimoContato: this.lastSeen.get(sessionId),
      respostas: (this.replies.get(sessionId) ?? []).map(
        ({ sessionId: _s, ...r }) => conectada && r.status === "na-fila" && now - r.createdAt > STUCK_MS ? { ...r, presa: true } : r
      ),
      ...pergunta ? { pergunta } : {},
      ...conectada && this.models.has(sessionId) ? { modelo: this.models.get(sessionId) } : {}
    };
  }
  /** Resumo sem texto, para o SSE: quem tem ponte e quantas na fila. */
  summary(include = () => true) {
    const out = {};
    const ids = /* @__PURE__ */ new Set([...this.lastSeen.keys(), ...this.replies.keys(), ...this.questions.keys()]);
    for (const id of ids) {
      if (!include(id)) continue;
      const q = this.question(id);
      out[id] = { conectada: this.connected(id), naFila: this.pending(id).length, pergunta: q?.status === "aberta" ? q.toolUseId : void 0 };
    }
    return out;
  }
};
var str2 = (v, max = 200) => typeof v === "string" && v.length > 0 && v.length <= max;
var time = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
function validAnexo(v) {
  if (!v || typeof v !== "object") return null;
  const a = v;
  if (!str2(a.id) || !str2(a.nome) || !str2(a.caminho, 1e3) || !str2(a.tipo) || typeof a.tamanho !== "number") return null;
  return { id: a.id, nome: a.nome, caminho: a.caminho, tamanho: a.tamanho, tipo: a.tipo, ...time(a.criadoEm) ? { criadoEm: a.criadoEm } : {} };
}
function validReply(v) {
  if (!v || typeof v !== "object") return null;
  const r = v;
  if (!UUID3.test(String(r.id)) || !Ponte.validSessionId(r.sessionId)) return null;
  if (typeof r.text !== "string" || r.text.length > MAX_REPLY_CHARS) return null;
  if (r.status !== "na-fila" && r.status !== "aguardando" && r.status !== "entregue") return null;
  if (!time(r.createdAt)) return null;
  if (r.status === "entregue" && !time(r.deliveredAt)) return null;
  let anexos;
  if (r.anexos !== void 0) {
    if (!Array.isArray(r.anexos) || r.anexos.length > MAX_FILES_PER_REPLY) return null;
    anexos = [];
    for (const a of r.anexos) {
      const ok = validAnexo(a);
      if (!ok) return null;
      anexos.push(ok);
    }
  }
  const escolha = r.escolha === void 0 ? void 0 : parseEscolha(r.escolha);
  if (escolha === null) return null;
  if (!r.text.trim() && !anexos?.length && !escolha?.fixar) return null;
  return {
    id: r.id,
    sessionId: r.sessionId,
    text: r.text,
    status: r.status,
    createdAt: r.createdAt,
    ...r.status === "entregue" ? { deliveredAt: r.deliveredAt } : {},
    ...anexos?.length ? { anexos } : {},
    ...r.urgente === true ? { urgente: true } : {},
    ...time(r.receivedAt) ? { receivedAt: r.receivedAt } : {},
    ...r.status === "entregue" && (r.como === "vez" || r.como === "no-meio") ? { como: r.como } : {},
    ...escolha ? { escolha } : {}
  };
}
function validQuestion(v) {
  if (!v || typeof v !== "object") return null;
  const q = v;
  if (!str2(q.toolUseId) || !Array.isArray(q.questions) || !q.questions.length) return null;
  if (q.status !== "aberta" && q.status !== "respondida") return null;
  if (!time(q.createdAt)) return null;
  for (const item of q.questions) {
    if (!item || typeof item !== "object") return null;
    const it = item;
    if (typeof it.question !== "string" || !Array.isArray(it.options)) return null;
  }
  let answers;
  if (q.status === "respondida") {
    if (!q.answers || typeof q.answers !== "object" || Array.isArray(q.answers)) return null;
    answers = {};
    for (const [k, val] of Object.entries(q.answers)) {
      if (typeof val !== "string") return null;
      answers[k] = val;
    }
  }
  return {
    toolUseId: q.toolUseId,
    questions: q.questions,
    status: q.status,
    createdAt: q.createdAt,
    lastPoll: time(q.lastPoll) ? q.lastPoll : q.createdAt,
    ...time(q.answeredAt) ? { answeredAt: q.answeredAt } : {},
    ...answers ? { answers } : {}
  };
}

// server/allowlist.ts
import { mkdirSync as mkdirSync4, readFileSync as readFileSync6, renameSync as renameSync2, writeFileSync as writeFileSync4 } from "node:fs";
import { dirname as dirname3, join as join8 } from "node:path";

// shared/ponte-lista.ts
var MAX_NOME = 40;
var MAX_TITULO_CANDIDATA = 80;
var PERIODOS_CANDIDATAS = [
  { id: "24h", rotulo: "24 horas", ms: 24 * 36e5 },
  { id: "3d", rotulo: "3 dias", ms: 3 * 24 * 36e5 },
  { id: "7d", rotulo: "7 dias", ms: 7 * 24 * 36e5 },
  { id: "15d", rotulo: "15 dias", ms: 15 * 24 * 36e5 },
  { id: "30d", rotulo: "30 dias", ms: 30 * 24 * 36e5 },
  { id: "todo", rotulo: "Todo o per\xEDodo", ms: null }
];
var UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
function validarNome(v) {
  if (v === void 0 || v === null) return { ok: true };
  if (typeof v !== "string") return { ok: false, erro: "nome inv\xE1lido" };
  if (CONTROLE.test(v)) return { ok: false, erro: "nome com caractere de controle" };
  const nome = v.trim();
  if (nome.length > MAX_NOME) return { ok: false, erro: `nome com mais de ${MAX_NOME} caracteres` };
  return nome ? { ok: true, nome } : { ok: true };
}

// server/allowlist.ts
var ALLOWLIST_FILE = join8(TOKEN_DIR, "ponte-sessoes.json");
function parseAllowlist(text) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const list = v.sessoes;
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const o = item;
    if (typeof o.id !== "string" || !UUID4.test(o.id)) return null;
    if (o.nome !== void 0 && typeof o.nome !== "string") return null;
    const id = o.id.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const nome = typeof o.nome === "string" ? o.nome.trim().slice(0, MAX_NOME) : "";
    out.push(nome ? { id, nome } : { id });
  }
  return out;
}
function readAllowlist(file = ALLOWLIST_FILE) {
  let text;
  try {
    text = readFileSync6(file, "utf8");
  } catch {
    return null;
  }
  return parseAllowlist(text);
}
function writeAllowlist(entries, file = ALLOWLIST_FILE) {
  mkdirSync4(dirname3(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.tmp`;
  const body = { sessoes: entries.map((e) => e.nome ? { id: e.id, nome: e.nome } : { id: e.id }) };
  writeFileSync4(tmp, JSON.stringify(body, null, 2) + "\n", { encoding: "utf8", mode: 384 });
  renameSync2(tmp, file);
}
var Allowlist = class {
  cache = null;
  file;
  ttlMs;
  now;
  constructor(file = ALLOWLIST_FILE, ttlMs = 2e3, now = Date.now) {
    this.file = file;
    this.ttlMs = ttlMs;
    this.now = now;
  }
  /** id (minúsculo) → nome opcional */
  get() {
    const t = this.now();
    if (!this.cache || t - this.cache.at >= this.ttlMs) {
      const list = readAllowlist(this.file) ?? [];
      this.cache = { at: t, map: new Map(list.map((e) => [e.id, e.nome])) };
    }
    return this.cache.map;
  }
  has(id) {
    return this.get().has(id.toLowerCase());
  }
  /** Esquece o cache: a próxima leitura vai ao arquivo (depois que a própria sala escreveu nele). */
  recarregar() {
    this.cache = null;
  }
};

// server/app.ts
import { readFileSync as readFileSync7, existsSync as existsSync2, statSync as statSync4, writeFileSync as writeFileSync5, renameSync as renameSync3, mkdirSync as mkdirSync5, createReadStream } from "node:fs";
import { dirname as dirname4, extname, join as join9, normalize } from "node:path";

// shared/precos.ts
var PRECOS_DATA = "2026-10-06";
var PRECOS_FONTE = "tabela de modelos da skill claude-api do Claude Code (cache de 06/10/2026)";
var PRECOS = {
  "claude-fable-5-1": { entrada: 10, saida: 50, cacheLeitura: 0.25 },
  "claude-mythos-5-1": { entrada: 10, saida: 50, cacheLeitura: 0.25 },
  "claude-fable-5": { entrada: 10, saida: 50, cacheLeitura: 1 },
  "claude-mythos-5": { entrada: 10, saida: 50, cacheLeitura: 1 },
  "claude-opus-5-5": { entrada: 4, saida: 20, cacheLeitura: 0.2 },
  "claude-opus-5": { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  "claude-opus-4-8": { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  "claude-opus-4-7": { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  "claude-opus-4-6": { entrada: 5, saida: 25, cacheLeitura: 0.5 },
  "claude-sonnet-5-5": { entrada: 2, saida: 10, cacheLeitura: 0.2 },
  "claude-sonnet-5": { entrada: 2, saida: 10, cacheLeitura: 0.2 },
  "claude-sonnet-4-6": { entrada: 3, saida: 15, cacheLeitura: 0.3 },
  // Haiku 5.5: preço até 100 mil tokens de prompt (acima disso é maior; a estimativa ignora)
  "claude-haiku-5-5": { entrada: 0.1, saida: 0.5, cacheLeitura: 0.01 },
  "claude-haiku-4-5": { entrada: 1, saida: 5, cacheLeitura: 0.1 }
};
var ESCRITA_5M = 1.25;
var ESCRITA_1H = 2;
function modeloBase(modelo) {
  return modelo.replace(/\[.*?\]$/, "").replace(/-\d{8}$/, "").trim().toLowerCase();
}
function precoDe(modelo) {
  return PRECOS[modeloBase(modelo)];
}

// server/chamar.ts
import { existsSync } from "node:fs";
var MAX_CANDIDATAS = 1e3;
function encurtar(t) {
  const uma = t.replace(/\s+/g, " ").trim();
  return uma.length > MAX_TITULO_CANDIDATA ? uma.slice(0, MAX_TITULO_CANDIDATA - 1).trimEnd() + "\u2026" : uma;
}
function candidatas(snapshot, naLista, _agora) {
  return snapshot.filter((s) => UUID4.test(s.id) && !naLista.has(s.id.toLowerCase())).sort((a, b) => b.lastActivity - a.lastActivity).slice(0, MAX_CANDIDATAS).map((s) => ({ id: s.id.toLowerCase(), titulo: encurtar(s.title), ...s.cwd ? { cwd: s.cwd } : {}, lastActivity: s.lastActivity }));
}
function listaAtual(file) {
  const list = readAllowlist(file);
  if (list) return list;
  return existsSync(file) ? null : [];
}
var FORA_DO_FORMATO = { ok: false, status: 409, erro: "a lista da ponte est\xE1 fora do formato; corrija o arquivo antes (n\xE3o mexi nele)" };
function chamar(file, rawId, rawNome, existe) {
  if (typeof rawId !== "string" || !UUID4.test(rawId)) return { ok: false, status: 400, erro: "sessionId inv\xE1lido" };
  const id = rawId.toLowerCase();
  const nome = validarNome(rawNome);
  if (!nome.ok) return { ok: false, status: 400, erro: nome.erro };
  if (!existe(id)) return { ok: false, status: 404, erro: "conversa n\xE3o encontrada neste PC" };
  const list = listaAtual(file);
  if (!list) return FORA_DO_FORMATO;
  if (list.some((e) => e.id === id)) return { ok: false, status: 409, erro: "essa conversa j\xE1 est\xE1 na sala" };
  const entry = nome.nome ? { id, nome: nome.nome } : { id };
  writeAllowlist([...list, entry], file);
  return { ok: true, entry };
}
function renomear(file, rawId, rawNome) {
  if (typeof rawId !== "string" || !UUID4.test(rawId)) return { ok: false, status: 400, erro: "sessionId inv\xE1lido" };
  const id = rawId.toLowerCase();
  const nome = validarNome(rawNome);
  if (!nome.ok) return { ok: false, status: 400, erro: nome.erro };
  const list = listaAtual(file);
  if (!list) return FORA_DO_FORMATO;
  if (!list.some((e) => e.id === id)) return { ok: false, status: 404, erro: "essa conversa n\xE3o est\xE1 na sala" };
  const entry = nome.nome ? { id, nome: nome.nome } : { id };
  writeAllowlist(
    list.map((e) => e.id === id ? entry : e),
    file
  );
  return { ok: true, entry };
}
function tirar(file, rawId) {
  if (typeof rawId !== "string" || !UUID4.test(rawId)) return { ok: false, status: 400, erro: "sessionId inv\xE1lido" };
  const id = rawId.toLowerCase();
  const list = listaAtual(file);
  if (!list) return FORA_DO_FORMATO;
  const entry = list.find((e) => e.id === id);
  if (!entry) return { ok: false, status: 404, erro: "essa conversa n\xE3o est\xE1 na sala" };
  writeAllowlist(
    list.filter((e) => e.id !== id),
    file
  );
  return { ok: true, entry };
}

// server/plataforma.ts
import { execFile, execFileSync } from "node:child_process";
function comandoAbrirLink(url, plataforma = process.platform) {
  if (plataforma === "win32") return ["rundll32.exe", ["url.dll,FileProtocolHandler", url]];
  if (plataforma === "darwin") return ["open", [url]];
  return ["xdg-open", [url]];
}
var LINK_NOVA = /^claude:\/\/code\/new\?folder=[^\s"]+$/;
var executarReal = (cmd, args, cb) => {
  execFile(cmd, args, { windowsHide: true }, (err) => cb(err));
};
function abrirLink(url, plataforma = process.platform, executar = executarReal) {
  if (!LINK_NOVA.test(url)) throw new Error("link inesperado");
  const [cmd, args] = comandoAbrirLink(url, plataforma);
  executar(cmd, args, (err) => {
    if (err) console.error("[sala] n\xE3o abri o app:", err.name);
  });
}
var consultarReal = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", timeout: 3e3, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
function linkClaudeTemDono(plataforma = process.platform, consultar = consultarReal) {
  if (plataforma === "win32" || plataforma === "darwin") return true;
  try {
    return consultar("xdg-mime", ["query", "default", "x-scheme-handler/claude"]).trim().length > 0;
  } catch {
    return false;
  }
}
function modoNova(temLista, plataforma = process.platform, consultar) {
  if (!temLista) return "desligada";
  return linkClaudeTemDono(plataforma, consultar) ? "app" : "terminal";
}
function aspasSh(s) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
function comandoTerminal(pasta) {
  return `cd ${aspasSh(pasta)} && claude`;
}

// server/nova.ts
import { realpathSync as realpathSync2, statSync as statSync3 } from "node:fs";
var NOVA_EXPIRA_MS = 15 * 6e4;
var MAX_PASTA = 1024;
var MAX_PASTAS = 150;
var UNC = /^[\\/]{2}/;
var DRIVE = /^[A-Za-z]:[\\/]/;
var ehWindows = (s) => s === true || s === "win32";
var semCaixa = (s) => ehWindows(s) || s === "darwin";
var fsReal = {
  isDir: (p) => statSync3(p).isDirectory(),
  realpath: (p) => realpathSync2.native(p)
};
function validarPasta(raw, fs = fsReal, sistema = process.platform) {
  const win = ehWindows(sistema);
  if (typeof raw !== "string") return { ok: false, erro: "pasta inv\xE1lida" };
  if (raw.length > MAX_PASTA) return { ok: false, erro: "caminho comprido demais" };
  if (CONTROLE.test(raw)) return { ok: false, erro: "caminho com caractere de controle" };
  const p = raw.trim().replace(/^"(.*)"$/, "$1");
  if (!p) return { ok: false, erro: "escolha ou digite uma pasta" };
  if (UNC.test(p)) return { ok: false, erro: "pasta de rede n\xE3o vale; use uma pasta deste PC" };
  if (win ? !DRIVE.test(p) : !p.startsWith("/"))
    return { ok: false, erro: win ? "use o caminho completo (ex.: C:\\Projetos\\projeto)" : `use o caminho completo (ex.: ${sistema === "darwin" ? "/Users" : "/home"}/voce/projeto)` };
  let real;
  try {
    if (!fs.isDir(p)) return { ok: false, erro: "isso n\xE3o \xE9 uma pasta" };
    real = fs.realpath(p);
  } catch {
    return { ok: false, erro: "pasta n\xE3o encontrada" };
  }
  if (UNC.test(real) || CONTROLE.test(real)) return { ok: false, erro: "pasta de rede n\xE3o vale; use uma pasta deste PC" };
  return { ok: true, pasta: real };
}
var PRIMEIRA_PADRAO = "Oi! Esta conversa foi aberta pela Sala dos Claudinhos.";
var MAX_PRIMEIRA = 2e3;
function validarPrimeira(raw) {
  if (raw === void 0 || raw === null) return { ok: true, texto: PRIMEIRA_PADRAO };
  if (typeof raw !== "string") return { ok: false, erro: "primeira mensagem inv\xE1lida" };
  const t = raw.replace(/\r\n?/g, "\n").trim();
  if (!t) return { ok: true, texto: PRIMEIRA_PADRAO };
  if (t.length > MAX_PRIMEIRA) return { ok: false, erro: `primeira mensagem passa de ${MAX_PRIMEIRA} letras` };
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(t)) return { ok: false, erro: "primeira mensagem com caractere inv\xE1lido" };
  return { ok: true, texto: t };
}
function urlNova(pasta, primeira) {
  return `claude://code/new?folder=${encodeURIComponent(pasta)}${primeira ? `&q=${encodeURIComponent(primeira)}` : ""}`;
}
function mesmaPasta(a, b, sistema = process.platform) {
  if (!a || !b) return false;
  const win = ehWindows(sistema);
  const caixa = !semCaixa(sistema);
  const norm2 = (p) => {
    let s = win ? p.replace(/\//g, "\\") : p;
    while (s.length > 1 && /[\\/]$/.test(s) && !(win && /^[A-Za-z]:\\$/.test(s))) s = s.slice(0, -1);
    return caixa ? s : s.toLowerCase();
  };
  return norm2(a) === norm2(b);
}
function nasceuNaPasta(cwd, pasta, sistema = process.platform) {
  if (!cwd) return false;
  if (mesmaPasta(cwd, pasta, sistema)) return true;
  const win = ehWindows(sistema);
  const sep = win ? "\\" : "/";
  const c = win ? cwd.replace(/\//g, "\\") : cwd;
  const meio = `${sep}.claude${sep}worktrees${sep}`;
  const i = c.toLowerCase().lastIndexOf(meio);
  if (i <= 0) return false;
  const resto = c.slice(i + meio.length);
  return resto.length > 0 && !resto.includes(sep) && mesmaPasta(c.slice(0, i), pasta, sistema);
}
function pastasConhecidas(snapshot, sistema = process.platform) {
  const out = [];
  for (const s of [...snapshot].sort((a, b) => b.lastActivity - a.lastActivity)) {
    if (!s.cwd || CONTROLE.test(s.cwd) || UNC.test(s.cwd)) continue;
    if (out.some((o) => mesmaPasta(o.pasta, s.cwd, sistema))) continue;
    out.push({ pasta: s.cwd, lastActivity: s.lastActivity });
    if (out.length >= MAX_PASTAS) break;
  }
  return out;
}
function novoPedido(pasta, nome, snapshot, agora) {
  const n = validarNome(nome);
  if (!n.ok) return { ok: false, erro: n.erro };
  return {
    ok: true,
    pedido: {
      pasta,
      ...n.nome ? { nome: n.nome } : {},
      pedidoEm: agora,
      expiraEm: agora + NOVA_EXPIRA_MS,
      antes: new Set(snapshot.map((s) => s.id.toLowerCase()))
    }
  };
}
function acharNova(pedido, snapshot, naLista, criadaEm, sistema = process.platform) {
  const achadas = snapshot.filter((s) => {
    const id = s.id.toLowerCase();
    if (pedido.antes.has(id) || naLista.has(id)) return false;
    if (!nasceuNaPasta(s.cwd, pedido.pasta, sistema)) return false;
    const nasceu = criadaEm(id) || s.lastActivity;
    return nasceu >= pedido.pedidoEm;
  });
  if (!achadas.length) return null;
  return achadas.sort((a, b) => (criadaEm(a.id.toLowerCase()) || a.lastActivity) - (criadaEm(b.id.toLowerCase()) || b.lastActivity))[0];
}

// server/app.ts
var MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};
var SAVE_CONTACTS_EVERY_MS = 1e4;
function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
var BodyError = class extends Error {
};
async function readJsonBody(req, limit = 64 * 1024) {
  const text = await new Promise((resolve2, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new BodyError("corpo grande demais"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve2(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v;
  } catch {
    throw new BodyError("JSON inv\xE1lido");
  }
}
function createApp(deps) {
  const { host, port, token, store: store2, ponte, allowlist } = deps;
  const agora = deps.agora ?? Date.now;
  let config = deps.loadConfig();
  const clients = /* @__PURE__ */ new Set();
  if (deps.contactsFile) {
    try {
      ponte.restore(JSON.parse(readFileSync7(deps.contactsFile, "utf8")));
    } catch {
    }
  }
  if (deps.queueFile) {
    try {
      ponte.loadState(JSON.parse(readFileSync7(deps.queueFile, "utf8")));
    } catch {
    }
  }
  function saveQueue() {
    if (!deps.queueFile) return;
    try {
      mkdirSync5(dirname4(deps.queueFile), { recursive: true, mode: 448 });
      const tmp = `${deps.queueFile}.${process.pid}.tmp`;
      writeFileSync5(tmp, JSON.stringify(ponte.saveState()) + "\n", { encoding: "utf8", mode: 384 });
      renameSync3(tmp, deps.queueFile);
    } catch (err) {
      console.error("[sala] n\xE3o gravei a fila:", err?.name ?? "Error");
    }
  }
  ponte.onChange = saveQueue;
  function bridged(id) {
    return allowlist.get().has(id.toLowerCase());
  }
  function visibleSessions() {
    const allow = allowlist.get();
    const out = [];
    for (const s of store2.getSnapshot()) {
      const id = s.id.toLowerCase();
      if (!allow.has(id)) continue;
      const nome = allow.get(id);
      const consumo2 = deps.consumo?.resumo(s.id);
      const medida = ponte.medidaOf(id);
      out.push(nome || consumo2 || medida ? { ...s, ...nome ? { ponteNome: nome } : {}, ...consumo2 ? { consumo: consumo2 } : {}, ...medida ? { medida } : {} } : s);
    }
    return out;
  }
  function broadcast(event, data) {
    const payload = `event: ${event}
data: ${JSON.stringify(data)}

`;
    for (const c of clients) c.write(payload);
  }
  let lastSessionsJson = "";
  function pushSessions() {
    const list = visibleSessions();
    const json = JSON.stringify(list);
    if (json !== lastSessionsJson) {
      lastSessionsJson = json;
      broadcast("sessions", list);
    }
  }
  const ponteSummary = () => ponte.summary(bridged);
  let lastPonteJson = "";
  function pushPonteSummary() {
    const s = ponteSummary();
    const json = JSON.stringify(s);
    if (json !== lastPonteJson) {
      lastPonteJson = json;
      broadcast("ponte", s);
    }
  }
  let lastContactsJson = "";
  let lastContactsSave = 0;
  function saveContacts(force = false) {
    if (!deps.contactsFile) return;
    const now = Date.now();
    if (!force && now - lastContactsSave < SAVE_CONTACTS_EVERY_MS) return;
    const json = JSON.stringify(ponte.contacts());
    if (json === lastContactsJson) return;
    try {
      mkdirSync5(dirname4(deps.contactsFile), { recursive: true });
      const tmp = deps.contactsFile + ".tmp";
      writeFileSync5(tmp, json + "\n", "utf8");
      renameSync3(tmp, deps.contactsFile);
      lastContactsJson = json;
      lastContactsSave = now;
    } catch {
    }
  }
  const sistema = deps.plataforma ?? process.platform;
  let pedidoNova = null;
  let resultadoNova;
  function estadoNova() {
    const p = pedidoNova;
    return {
      ...p ? {
        pedido: {
          pasta: p.pasta,
          ...p.nome ? { nome: p.nome } : {},
          pedidoEm: p.pedidoEm,
          expiraEm: p.expiraEm,
          // pelo terminal: o comando que a pessoa roda na pasta (o app não está lá para abrir)
          ...p.modo === "terminal" ? { modo: "terminal", comando: comandoTerminal(p.pasta) } : {}
        }
      } : {},
      ...resultadoNova ? { resultado: resultadoNova } : {}
    };
  }
  function verificarNova() {
    const p = pedidoNova;
    if (!p || !deps.allowlistFile) return;
    const t = agora();
    if (t > p.expiraEm) {
      pedidoNova = null;
      resultadoNova = { tipo: "expirou", em: t };
      broadcast("ponte-nova", estadoNova());
      return;
    }
    const s = acharNova(p, store2.getSnapshot(), allowlist.get(), (id2) => store2.criadaEm?.(id2), sistema);
    if (!s) return;
    const id = s.id.toLowerCase();
    const r = chamar(deps.allowlistFile, id, p.nome, (x) => store2.has(x));
    pedidoNova = null;
    if (r.ok) {
      allowlist.recarregar?.();
      resultadoNova = { tipo: "entrou", id, rotulo: p.nome ?? s.title, em: t };
      pushSessions();
      pushPonteSummary();
    } else {
      resultadoNova = { tipo: "falhou", erro: r.erro, em: t };
    }
    broadcast("ponte-nova", estadoNova());
  }
  function tick() {
    verificarNova();
    pushSessions();
    pushPonteSummary();
    saveContacts();
    if (ponte.prune()) saveQueue();
  }
  function serveStatic(pathname, res) {
    const dist = deps.dist;
    if (!dist || !existsSync2(dist)) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
      res.end('O front ainda n\xE3o foi constru\xEDdo. Rode "npm start" (constr\xF3i e sobe) ou "npm run dev".');
      return;
    }
    let rel;
    try {
      rel = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
    } catch {
      res.writeHead(400).end();
      return;
    }
    let file = normalize(join9(dist, rel));
    if (!file.startsWith(dist)) {
      res.writeHead(403).end();
      return;
    }
    if (!existsSync2(file) || !statSync4(file).isFile()) file = join9(dist, "index.html");
    const isIndex = file.endsWith("index.html");
    const headers = {
      "content-type": MIME[extname(file)] || "application/octet-stream",
      "cache-control": isIndex ? "no-store" : "public, max-age=31536000, immutable",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin"
    };
    if (isIndex) {
      headers["content-security-policy"] = "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
      res.writeHead(200, headers);
      res.end(readFileSync7(file, "utf8").replace("__SALA_TOKEN__", token));
      return;
    }
    res.writeHead(200, headers);
    res.end(readFileSync7(file));
  }
  const notInList = (res) => send(res, 403, { erro: "sess\xE3o fora da lista da ponte" });
  const notFound = (res) => send(res, 404, { erro: "sess\xE3o n\xE3o encontrada" });
  async function handlePonte(path, url, req, res) {
    if (path === "/api/ponte/registrar" && req.method === "POST") {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      ponte.touch(id);
      pushSessions();
      pushPonteSummary();
      return send(res, 200, { ok: true });
    }
    if (path === "/api/ponte/respostas" && req.method === "GET") {
      const raw = url.searchParams.get("sessionId");
      if (!Ponte.validSessionId(raw)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = raw.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      ponte.touch(id);
      const ocupada = url.searchParams.get("ocupada");
      if (ocupada === "1" || ocupada === "0") ponte.setBusy(id, ocupada === "1");
      ponte.setModel(id, parseModeloDaSessao(url.searchParams.get("modelo"), url.searchParams.get("fixo"), url.searchParams.get("esforcoFixo")));
      pushSessions();
      pushPonteSummary();
      return send(res, 200, { respostas: ponte.pending(id) });
    }
    if (path === "/api/ponte/recebida" && req.method === "POST") {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const ok = ponte.receive(id, b.id);
      broadcast("ponte-resposta", { sessionId: id });
      return send(res, ok ? 200 : 404, { ok });
    }
    if (path === "/api/ponte/confirmar" && req.method === "POST") {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (b.como !== void 0 && b.como !== "vez" && b.como !== "no-meio") return send(res, 400, { erro: "como inv\xE1lido" });
      const ok = ponte.ack(id, b.id, b.como);
      pushPonteSummary();
      broadcast("ponte-resposta", { sessionId: id });
      return send(res, ok ? 200 : 404, { ok });
    }
    if (path === "/api/ponte/pergunta" && req.method === "POST") {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (!validToolUseId(b.toolUseId)) return send(res, 400, { erro: "toolUseId inv\xE1lido" });
      const questions = parseQuestions(b.questions);
      if (!questions) return send(res, 400, { erro: "perguntas fora do formato" });
      ponte.touch(id);
      ponte.openQuestion(id, b.toolUseId, questions);
      pushSessions();
      pushPonteSummary();
      broadcast("ponte-pergunta", { sessionId: id });
      return send(res, 200, { ok: true });
    }
    if (path === "/api/ponte/pergunta-resposta" && req.method === "GET") {
      const raw = url.searchParams.get("sessionId");
      const toolUseId = url.searchParams.get("toolUseId");
      if (!Ponte.validSessionId(raw)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = raw.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (!validToolUseId(toolUseId)) return send(res, 400, { erro: "toolUseId inv\xE1lido" });
      ponte.touch(id);
      return send(res, 200, ponte.pollQuestion(id, toolUseId));
    }
    if (path === "/api/ponte/pergunta-encerrar" && req.method === "POST") {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      if (!validToolUseId(b.toolUseId)) return send(res, 400, { erro: "toolUseId inv\xE1lido" });
      const how = b.como;
      if (how !== "sala" && how !== "app" && how !== "cancelada") return send(res, 400, { erro: "como inv\xE1lido" });
      const ok = ponte.closeQuestion(id, b.toolUseId, how);
      pushPonteSummary();
      broadcast("ponte-pergunta", { sessionId: id });
      return send(res, ok ? 200 : 404, { ok });
    }
    if (path === "/api/ponte/responder-pergunta" && req.method === "POST") {
      const b = await readJsonBody(req, 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store2.has(id) || !bridged(id)) return notFound(res);
      const r = ponte.answerQuestion(id, b.toolUseId, b.respostas);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      pushPonteSummary();
      broadcast("ponte-pergunta", { sessionId: id });
      return send(res, 200, { ok: true, status: "respondida" });
    }
    if (path === "/api/ponte/comandos" && req.method === "POST") {
      const b = await readJsonBody(req, 256 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const list = parseComandos(b.comandos);
      if (!list) return send(res, 400, { erro: "comandos fora do formato" });
      ponte.setCommands(id, list);
      return send(res, 200, { ok: true });
    }
    if (path === "/api/ponte/agentes" && req.method === "POST") {
      const b = await readJsonBody(req, 256 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const list = parseAgentes(b.agentes);
      if (!list) return send(res, 400, { erro: "agentes fora do formato" });
      ponte.setAgents(id, list);
      return send(res, 200, { ok: true });
    }
    if (path === "/api/ponte/agentes" && req.method === "GET") {
      const raw = url.searchParams.get("sessionId");
      if (!Ponte.validSessionId(raw) || !bridged(raw)) return notFound(res);
      const fromMod = ponte.agentsOf(raw.toLowerCase());
      if (fromMod) return send(res, 200, { fonte: "sessao", agentes: fromMod });
      return send(res, 200, { fonte: "disco", agentes: deps.userAgents?.() ?? [] });
    }
    if (path === "/api/ponte/medida" && req.method === "POST") {
      const b = await readJsonBody(req, 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      const id = b.sessionId.toLowerCase();
      if (!allowlist.get().has(id)) return notInList(res);
      const m = parseMedida(b);
      if (!m) return send(res, 400, { erro: "medida fora do formato" });
      ponte.touch(id);
      if (ponte.setMedida(id, m)) pushSessions();
      return send(res, 200, { ok: true });
    }
    if (path === "/api/ponte/anexo-arquivo" && req.method === "GET") {
      const raw = url.searchParams.get("sessionId");
      const anexoId = url.searchParams.get("id");
      if (!Ponte.validSessionId(raw) || !bridged(raw)) return notFound(res);
      if (!deps.anexosDir) return send(res, 503, { erro: "anexos desligados" });
      const id = raw.toLowerCase();
      const anexo = ponte.attachmentOf(id, anexoId);
      const f = anexo ? arquivoDoAnexo(deps.anexosDir, id, anexo) : null;
      if (!f) return send(res, 404, { erro: "anexo n\xE3o encontrado (ou j\xE1 apagado)" });
      res.writeHead(200, f.headers);
      const stream = createReadStream(f.caminho);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
      return;
    }
    if (path === "/api/ponte/comandos" && req.method === "GET") {
      const raw = url.searchParams.get("sessionId");
      if (!Ponte.validSessionId(raw) || !bridged(raw)) return notFound(res);
      const fromMod = ponte.commandsOf(raw.toLowerCase());
      if (fromMod) return send(res, 200, { fonte: "sessao", comandos: fromMod });
      return send(res, 200, { fonte: "disco", comandos: deps.userSkills?.() ?? [] });
    }
    if (path === "/api/ponte/anexo" && req.method === "POST") {
      const b = await readJsonBody(req, Math.ceil(MAX_ANY_BYTES * 4 / 3) + 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store2.has(id) || !bridged(id)) return notFound(res);
      if (!deps.anexosDir) return send(res, 503, { erro: "anexos desligados" });
      if (!ponte.canUpload(id)) return send(res, 429, { erro: "anexos demais esperando resposta nessa sess\xE3o" });
      const r = saveAttachment(deps.anexosDir, id, b.nome, b.tipo, b.base64);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      ponte.addUpload(id, r.anexo);
      const { caminho: _c, ...pub } = r.anexo;
      return send(res, 200, pub);
    }
    if (path === "/api/ponte/enviar" && req.method === "POST") {
      const b = await readJsonBody(req, 64 * 1024);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store2.has(id) || !bridged(id)) return notFound(res);
      const r = ponte.enqueue(id, b.text, b.anexos ?? [], b.urgente ?? false, b.escolha);
      if (!r.ok) return send(res, 400, { erro: r.erro });
      pushPonteSummary();
      broadcast("ponte-resposta", { sessionId: id });
      return send(res, 200, { id: r.reply.id, status: r.reply.status, ...r.reply.urgente ? { urgente: true } : {} });
    }
    if (path === "/api/ponte/urgente" && req.method === "POST") {
      const b = await readJsonBody(req);
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store2.has(id) || !bridged(id)) return notFound(res);
      const r = ponte.urge(id, b.id);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      broadcast("ponte-resposta", { sessionId: id });
      return send(res, 200, { id: r.reply.id, status: r.reply.status, urgente: true });
    }
    if (path === "/api/ponte/estado" && req.method === "GET") {
      const raw = url.searchParams.get("sessionId");
      if (!Ponte.validSessionId(raw)) return send(res, 400, { erro: "sessionId inv\xE1lido" });
      if (!bridged(raw)) return notFound(res);
      const id = raw.toLowerCase();
      return send(res, 200, comCiclo(id, ponte.status(id)));
    }
    if (path === "/api/ponte/candidatas" && req.method === "GET") {
      if (!deps.allowlistFile) return send(res, 503, { erro: "chamar pela sala est\xE1 desligado" });
      return send(res, 200, { candidatas: candidatas(store2.getSnapshot(), allowlist.get(), Date.now()) });
    }
    if (path === "/api/ponte/pastas" && req.method === "GET") {
      return send(res, 200, { pastas: pastasConhecidas(store2.getSnapshot(), sistema) });
    }
    if (path === "/api/ponte/nova" && req.method === "GET") {
      verificarNova();
      return send(res, 200, estadoNova());
    }
    if (path === "/api/ponte/nova" && req.method === "POST") {
      if (!deps.allowlistFile || !deps.abrirLink && !deps.novaPeloTerminal) return send(res, 503, { erro: "conversa nova pela sala est\xE1 desligada" });
      const b = await readJsonBody(req);
      const v = validarPasta(b.pasta, deps.fsPasta ?? fsReal, sistema);
      if (!v.ok) return send(res, 400, { erro: v.erro });
      const n = novoPedido(v.pasta, b.nome, store2.getSnapshot(), agora());
      if (!n.ok) return send(res, 400, { erro: n.erro });
      const primeira = validarPrimeira(b.primeira);
      if (!primeira.ok) return send(res, 400, { erro: primeira.erro });
      if (deps.abrirLink) {
        try {
          await deps.abrirLink(urlNova(v.pasta, primeira.texto));
        } catch (err) {
          console.error("[sala] n\xE3o abri o app:", err?.name ?? "Error");
          return send(res, 502, { erro: "n\xE3o consegui abrir o app do Claude" });
        }
      }
      pedidoNova = deps.abrirLink ? n.pedido : { ...n.pedido, modo: "terminal" };
      resultadoNova = void 0;
      broadcast("ponte-nova", estadoNova());
      return send(res, 200, estadoNova());
    }
    if (path === "/api/ponte/escolher-pasta" && req.method === "POST") {
      if (!deps.escolherPasta) return send(res, 503, { erro: "n\xE3o h\xE1 janela de pastas neste computador; digite o caminho" });
      await readJsonBody(req);
      let escolhida;
      try {
        escolhida = await deps.escolherPasta();
      } catch (err) {
        if (err?.name === "SemJanelaDePastas")
          return send(res, 503, { erro: "n\xE3o h\xE1 janela de pastas neste computador (instale o zenity ou o kdialog); digite o caminho" });
        return send(res, 502, { erro: "a janela de pastas n\xE3o abriu" });
      }
      if (escolhida === null) return send(res, 200, { pasta: null });
      const v = validarPasta(escolhida, deps.fsPasta ?? fsReal, sistema);
      if (!v.ok) return send(res, 400, { erro: v.erro });
      return send(res, 200, { pasta: v.pasta });
    }
    if (path === "/api/ponte/nova-cancelar" && req.method === "POST") {
      await readJsonBody(req);
      pedidoNova = null;
      resultadoNova = void 0;
      broadcast("ponte-nova", estadoNova());
      return send(res, 200, estadoNova());
    }
    if ((path === "/api/ponte/chamar" || path === "/api/ponte/tirar" || path === "/api/ponte/renomear") && req.method === "POST") {
      if (!deps.allowlistFile) return send(res, 503, { erro: "chamar pela sala est\xE1 desligado" });
      const b = await readJsonBody(req);
      const r = path === "/api/ponte/chamar" ? chamar(deps.allowlistFile, b.sessionId, b.nome, (id) => store2.has(id)) : path === "/api/ponte/renomear" ? renomear(deps.allowlistFile, b.sessionId, b.nome) : tirar(deps.allowlistFile, b.sessionId);
      if (!r.ok) return send(res, r.status, { erro: r.erro });
      allowlist.recarregar?.();
      pushSessions();
      pushPonteSummary();
      return send(res, 200, { ok: true, id: r.entry.id, ...r.entry.nome ? { nome: r.entry.nome } : {} });
    }
    if (path.startsWith("/api/ponte/mural")) return handleMural(path, req, res);
    if (path === "/api/ponte/desligar" && req.method === "POST") {
      if (!deps.desligar) return send(res, 503, { erro: "desligar pela ponte est\xE1 desligado" });
      send(res, 200, { ok: true });
      setTimeout(() => deps.desligar?.(), 50);
      return;
    }
    return send(res, 404, { erro: "rota desconhecida" });
  }
  async function handleMural(path, req, res) {
    const mural = deps.mural;
    if (!mural) return send(res, 503, { erro: "mural desligado" });
    if (path === "/api/ponte/mural" && req.method === "GET") return send(res, 200, { bilhetes: mural.lista() });
    if (path === "/api/ponte/mural/pregar" && req.method === "POST") {
      const b = await readJsonBody(req, 8 * 1024);
      const r = mural.pregar(b.texto, b.cor);
      if (!r.ok) return send(res, 400, { erro: r.erro });
      broadcast("mural", { bilhetes: mural.lista() });
      return send(res, 200, r.bilhete);
    }
    if (path === "/api/ponte/mural/tirar" && req.method === "POST") {
      const b = await readJsonBody(req, 8 * 1024);
      if (!mural.tirar(b.id)) return send(res, 404, { erro: "bilhete n\xE3o encontrado" });
      broadcast("mural", { bilhetes: mural.lista() });
      return send(res, 200, { ok: true });
    }
    if (path === "/api/ponte/mural/entregue" && req.method === "POST") {
      const b = await readJsonBody(req, 8 * 1024);
      const bilhete = mural.achar(b.id);
      if (!bilhete) return send(res, 404, { erro: "bilhete n\xE3o encontrado" });
      if (bilhete.entregue) return send(res, 409, { erro: "bilhete j\xE1 entregue" });
      if (!Ponte.validSessionId(b.sessionId)) return notFound(res);
      const id = b.sessionId.toLowerCase();
      if (!store2.has(id) || !bridged(id)) return notFound(res);
      const resposta = typeof b.replyId === "string" ? ponte.status(id).respostas.find((r) => r.id === b.replyId) : void 0;
      if (!resposta || resposta.text !== bilhete.texto) return send(res, 409, { erro: "essa resposta n\xE3o est\xE1 na fila dessa conversa" });
      const nome = allowlist.get().get(id) || store2.getSnapshot().find((s) => s.id.toLowerCase() === id)?.title || "claudinho";
      const marcado = mural.marcarEntregue(bilhete.id, { sessionId: id, nome, replyId: resposta.id });
      if (!marcado) return send(res, 409, { erro: "bilhete j\xE1 entregue" });
      broadcast("mural", { bilhetes: mural.lista() });
      return send(res, 200, marcado);
    }
    return send(res, 404, { erro: "rota desconhecida" });
  }
  function comCiclo(sessionId, st) {
    const comAnexos = st.respostas.some((r) => r.anexos?.length);
    const entries = comAnexos ? store2.getEntries?.(sessionId) ?? [] : [];
    const now = Date.now();
    return {
      ...st,
      respostas: st.respostas.map((r) => {
        if (!r.anexos?.length) return r;
        const ciclo = cicloDosAnexos(entries, r.anexos, r.status === "entregue" ? r.deliveredAt ?? r.createdAt : void 0);
        return {
          ...r,
          anexos: r.anexos.map((a, i) => {
            const { caminho, ...pub } = a;
            const expiraEm = (a.criadoEm ?? r.createdAt) + KEEP_MS;
            return { ...pub, ...ciclo[i], expiraEm, ...expiraEm <= now || !existsSync2(caminho) ? { apagado: true } : {} };
          })
        };
      })
    };
  }
  async function handler(req, res) {
    try {
      const url = new URL(req.url || "/", `http://${host}:${port}`);
      const path = url.pathname;
      const rejected = checkRequest({ method: req.method || "GET", path, headers: req.headers }, port, token);
      if (rejected) return send(res, rejected.status, { erro: rejected.erro });
      res.setHeader("x-content-type-options", "nosniff");
      if (path.startsWith("/api/ponte/")) return await handlePonte(path, url, req, res);
      if (path === "/api/versao" && req.method === "GET") {
        return send(res, 200, {
          nome: "sala-dos-claudinhos",
          versao: deps.versao ?? "0.0.0",
          plataforma: deps.plataforma ?? process.platform,
          conversaNova: !!(deps.allowlistFile && deps.abrirLink),
          // 'app', 'terminal' (sem app desktop: a pessoa roda claude na pasta) ou 'desligada'
          modoNova: !deps.allowlistFile ? "desligada" : deps.abrirLink ? "app" : deps.novaPeloTerminal ? "terminal" : "desligada",
          escolherPasta: !!deps.escolherPasta
        });
      }
      if (path === "/api/sessions" && req.method === "GET") return send(res, 200, visibleSessions());
      if (path === "/api/config" && req.method === "GET") return send(res, 200, config);
      if (path === "/api/config" && req.method === "PUT") {
        config = sanitizeConfig(await readJsonBody(req));
        deps.saveConfig(config);
        broadcast("config", config);
        return send(res, 200, config);
      }
      if (path === "/api/consumo" && req.method === "GET") {
        if (!deps.consumo) return send(res, 503, { erro: "consumo desligado" });
        const precos = { data: PRECOS_DATA, fonte: PRECOS_FONTE, estimativa: true, tabela: PRECOS };
        const raw = url.searchParams.get("sessionId");
        if (raw !== null) {
          if (!Ponte.validSessionId(raw)) return notFound(res);
          const id = raw.toLowerCase();
          if (!store2.has(id) || !bridged(id)) return notFound(res);
          const d = deps.consumo.detalhe(id);
          if (!d) return notFound(res);
          return send(res, 200, { sessoes: [d], precos });
        }
        const sessoes = [];
        for (const s of visibleSessions()) {
          const d = deps.consumo.detalhe(s.id);
          if (d) sessoes.push(d);
        }
        return send(res, 200, { sessoes, precos });
      }
      if (path === "/api/dia" && req.method === "GET") {
        if (!deps.dia) return send(res, 503, { erro: "n\xFAmeros do dia desligados" });
        const sessoes = [];
        for (const s of visibleSessions()) {
          const d = deps.dia.daSessao(s.id);
          if (d) sessoes.push(d);
        }
        const body = { dia: deps.dia.hoje(), sessoes };
        return send(res, 200, body);
      }
      const m = path.match(/^\/api\/sessions\/([0-9a-f-]{36})\/messages$/i);
      if (m && req.method === "GET") {
        if (!bridged(m[1])) return notFound(res);
        const msgs = store2.getMessages(m[1].toLowerCase(), url.searchParams.get("agent") || void 0);
        if (!msgs) return send(res, 404, { erro: "sess\xE3o ou subagente n\xE3o encontrado" });
        return send(res, 200, msgs);
      }
      if (path === "/api/events" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
        res.write(`retry: 2000
event: sessions
data: ${JSON.stringify(visibleSessions())}

`);
        res.write(`event: ponte
data: ${JSON.stringify(ponteSummary())}

`);
        clients.add(res);
        const ping = setInterval(() => res.write(": ping\n\n"), 25e3);
        req.on("close", () => {
          clearInterval(ping);
          clients.delete(res);
        });
        return;
      }
      if (path.startsWith("/api/")) return send(res, 404, { erro: "rota desconhecida" });
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { erro: "m\xE9todo n\xE3o permitido" });
      serveStatic(path, res);
    } catch (err) {
      if (err instanceof BodyError) {
        if (!res.headersSent) send(res, 400, { erro: err.message });
        return;
      }
      console.error("[sala] erro na requisi\xE7\xE3o:", err?.name ?? "Error");
      if (!res.headersSent) send(res, 500, { erro: "falha interna" });
      else res.end();
    }
  }
  function close() {
    saveContacts(true);
    for (const c of clients) c.end();
  }
  return { handler, tick, pushSessions, visibleSessions, verificarNova, close, clientCount: () => clients.size };
}

// server/jsonl.ts
import { closeSync as closeSync2, openSync as openSync2, readSync as readSync2 } from "node:fs";
var LeitorJsonl = class {
  /** primeiro byte do arquivo coberto pela leitura (0 = arquivo inteiro) */
  inicio = -1;
  /** próximo byte a ler */
  offset = 0;
  /** quantos bytes foram lidos no total (para os testes conferirem que nada é relido) */
  bytesLidos = 0;
  tamanho = -1;
  mtime = -1;
  file;
  janela;
  constructor(file, janela2) {
    this.file = file;
    this.janela = janela2;
  }
  /** O arquivo foi reescrito ou truncado: esquece o que leu. */
  zerar() {
    this.inicio = -1;
    this.offset = 0;
  }
  /** Lê o que é novo. Devolve true quando algo mudou. */
  atualizar() {
    const st = safeStat(this.file);
    if (!st) return false;
    if (st.size === this.tamanho && st.mtimeMs === this.mtime) return false;
    this.tamanho = st.size;
    this.mtime = st.mtimeMs;
    if (st.size < this.offset) this.zerar();
    if (st.size === this.offset) return false;
    let start = this.offset;
    let cortado = false;
    if (this.inicio < 0 || st.size - start > this.janela) {
      start = Math.max(this.offset, st.size - this.janela);
      cortado = start > 0 && start !== this.offset;
      if (this.inicio < 0) this.inicio = start;
    }
    const n = st.size - start;
    const buf = Buffer.alloc(n);
    const fd = openSync2(this.file, "r");
    try {
      readSync2(fd, buf, 0, n, start);
    } finally {
      closeSync2(fd);
    }
    this.bytesLidos += n;
    const fim = buf.lastIndexOf(10);
    if (fim < 0) {
      if (cortado) this.offset = start;
      return false;
    }
    let texto = buf.subarray(0, fim + 1).toString("utf8");
    if (cortado) texto = texto.slice(texto.indexOf("\n") + 1);
    this.offset = start + fim + 1;
    let mudou = false;
    for (const linha of texto.split("\n")) {
      if (!linha || linha[0] !== "{") continue;
      let raw;
      try {
        raw = JSON.parse(linha);
      } catch {
        continue;
      }
      if (this.linha(raw)) mudou = true;
    }
    return mudou;
  }
  /** O que foi lido cobre o arquivo desde o começo. */
  get inteiro() {
    return this.inicio === 0;
  }
};

// server/consumo.ts
var FUSO = "America/Sao_Paulo";
var JANELA_BYTES = 8 * 1024 * 1024;
var formatos = /* @__PURE__ */ new Map();
function diaLocal(ms, fuso = FUSO) {
  let f = formatos.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" });
    formatos.set(fuso, f);
  }
  return f.format(new Date(ms));
}
var num3 = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
function registroDe(raw, fuso = FUSO) {
  if (!raw || raw.type !== "assistant") return null;
  const m = raw.message;
  const u = m?.usage;
  if (!u || typeof u !== "object") return null;
  const modelo = typeof m.model === "string" ? m.model : "";
  if (!modelo || modelo === "<synthetic>") return null;
  const id = typeof m.id === "string" && m.id || typeof raw.requestId === "string" && raw.requestId || typeof raw.uuid === "string" && raw.uuid;
  if (!id) return null;
  const ts = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) || 0 : 0;
  if (!ts) return null;
  return {
    id,
    ts,
    dia: diaLocal(ts, fuso),
    modelo,
    entrada: num3(u.input_tokens),
    saida: num3(u.output_tokens),
    cacheEscrita: num3(u.cache_creation_input_tokens),
    cacheEscrita1h: num3(u.cache_creation?.ephemeral_1h_input_tokens),
    cacheLeitura: num3(u.cache_read_input_tokens)
  };
}
function pedidoDaPessoa(raw) {
  if (!raw || raw.type !== "user" || raw.isMeta || raw.toolUseResult || raw.isSidechain) return false;
  const t = humanText(raw).trim();
  return !!t && !t.startsWith("<");
}
var usoZero = () => ({ entrada: 0, saida: 0, cacheEscrita: 0, cacheLeitura: 0 });
var totalDe = (u) => u.entrada + u.saida + u.cacheEscrita + u.cacheLeitura;
function somar(a, r) {
  a.entrada += r.entrada;
  a.saida += r.saida;
  a.cacheEscrita += r.cacheEscrita;
  a.cacheLeitura += r.cacheLeitura;
}
var contextoDe = (r) => r.entrada + r.cacheLeitura + r.cacheEscrita;
function custoDe(r) {
  const p = precoDe(r.modelo);
  if (!p) return void 0;
  const w1h = Math.min(r.cacheEscrita1h, r.cacheEscrita);
  const w5m = r.cacheEscrita - w1h;
  return (r.entrada * p.entrada + r.saida * p.saida + r.cacheLeitura * p.cacheLeitura + w5m * p.entrada * ESCRITA_5M + w1h * p.entrada * ESCRITA_1H) / 1e6;
}
var LeitorDeUso = class extends LeitorJsonl {
  registros = /* @__PURE__ */ new Map();
  /** timestamp da última mensagem da pessoa */
  ultimoPedidoEm = 0;
  fuso;
  constructor(file, janela2 = JANELA_BYTES, fuso = FUSO) {
    super(file, janela2);
    this.fuso = fuso;
  }
  linha(raw) {
    if (raw?.type === "user") {
      if (pedidoDaPessoa(raw)) {
        const ts = Date.parse(raw.timestamp) || 0;
        if (ts > this.ultimoPedidoEm) this.ultimoPedidoEm = ts;
      }
      return false;
    }
    const r = registroDe(raw, this.fuso);
    if (!r) return false;
    const antes = this.registros.get(r.id);
    if (antes) {
      antes.entrada = Math.max(antes.entrada, r.entrada);
      antes.saida = Math.max(antes.saida, r.saida);
      antes.cacheEscrita = Math.max(antes.cacheEscrita, r.cacheEscrita);
      antes.cacheEscrita1h = Math.max(antes.cacheEscrita1h, r.cacheEscrita1h);
      antes.cacheLeitura = Math.max(antes.cacheLeitura, r.cacheLeitura);
    } else this.registros.set(r.id, r);
    return true;
  }
  zerar() {
    super.zerar();
    this.registros.clear();
    this.ultimoPedidoEm = 0;
  }
  /** Registro mais antigo lido (ms). */
  primeiroTs() {
    let min;
    for (const r of this.registros.values()) if (min === void 0 || r.ts < min) min = r.ts;
    return min;
  }
  ultimo() {
    let u;
    for (const r of this.registros.values()) if (!u || r.ts >= u.ts) u = r;
    return u;
  }
};
function somaDoLeitor(l, dia2) {
  const hoje = usoZero();
  const total = usoZero();
  for (const r of l.registros.values()) {
    somar(total, r);
    if (r.dia === dia2) somar(hoje, r);
  }
  return { hoje, total };
}
var Consumo = class {
  leitores = /* @__PURE__ */ new Map();
  arquivos = /* @__PURE__ */ new Map();
  fuso;
  janela;
  agora;
  subMs;
  fontes;
  constructor(fontes, o = {}) {
    this.fontes = fontes;
    this.fuso = o.fuso ?? FUSO;
    this.janela = o.janela ?? JANELA_BYTES;
    this.agora = o.agora ?? Date.now;
    this.subMs = o.subagentesMs ?? 5e3;
  }
  leitor(file, now) {
    let e = this.leitores.get(file);
    if (!e) {
      e = { leitor: new LeitorDeUso(file, this.janela, this.fuso), usadoEm: now };
      this.leitores.set(file, e);
    }
    e.usadoEm = now;
    e.leitor.atualizar();
    return e.leitor;
  }
  arquivosDe(id, now) {
    const c = this.arquivos.get(id);
    if (c && now - c.em < this.subMs) return c.v;
    const v = this.fontes.arquivosDeUso(id);
    this.arquivos.set(id, { em: now, v });
    return v;
  }
  detalhe(id) {
    const now = this.agora();
    const arq = this.arquivosDe(id, now);
    if (!arq) return null;
    const dia2 = diaLocal(now, this.fuso);
    const principal = this.leitor(arq.principal, now);
    const subs = arq.subagentes.map((s) => ({ s, l: this.leitor(s.file, now) }));
    const pr = somaDoLeitor(principal, dia2);
    const hoje = { ...pr.hoje };
    const total = { ...pr.total };
    const modelos = /* @__PURE__ */ new Map();
    let custoHoje;
    let custoTotal;
    const desde = principal.ultimoPedidoEm || principal.ultimo()?.ts || 0;
    const ultimaVez = usoZero();
    const todos = [principal, ...subs.map((x) => x.l)];
    for (const l of todos) {
      for (const r of l.registros.values()) {
        let m = modelos.get(r.modelo);
        if (!m) {
          m = { modelo: r.modelo, hoje: usoZero(), total: usoZero() };
          modelos.set(r.modelo, m);
        }
        somar(m.total, r);
        const c = custoDe(r);
        if (c !== void 0) {
          m.custoTotal = (m.custoTotal ?? 0) + c;
          custoTotal = (custoTotal ?? 0) + c;
        }
        if (r.dia === dia2) {
          somar(m.hoje, r);
          if (c !== void 0) {
            m.custoHoje = (m.custoHoje ?? 0) + c;
            custoHoje = (custoHoje ?? 0) + c;
          }
        }
        if (desde && r.ts >= desde) somar(ultimaVez, r);
      }
    }
    const subagentes = [];
    for (const { s, l } of subs) {
      if (!l.registros.size) continue;
      const t = somaDoLeitor(l, dia2);
      somar(hoje, t.hoje);
      somar(total, t.total);
      const u = l.ultimo();
      subagentes.push({
        agentId: s.agentId,
        ...s.description ? { descricao: s.description } : {},
        ...s.agentType ? { tipo: s.agentType } : {},
        hoje: t.hoje,
        total: t.total,
        ...u ? { contexto: contextoDe(u) } : {}
      });
    }
    subagentes.sort((a, b) => totalDe(b.hoje) - totalDe(a.hoje) || totalDe(b.total) - totalDe(a.total));
    const ult = principal.ultimo();
    const primeiro = principal.primeiroTs();
    const parcial = !principal.inteiro && primeiro !== void 0 && diaLocal(primeiro, this.fuso) >= dia2;
    return {
      sessionId: id,
      dia: dia2,
      hoje,
      total,
      principal: pr,
      porModelo: [...modelos.values()].sort((a, b) => totalDe(b.hoje) - totalDe(a.hoje) || totalDe(b.total) - totalDe(a.total)),
      ...desde && totalDe(ultimaVez) ? { ultimaVez: { ...ultimaVez, desde } } : {},
      ...ult ? { contexto: contextoDe(ult), modeloAtual: ult.modelo } : {},
      subagentes,
      ...primeiro !== void 0 ? { desde: primeiro } : {},
      parcial,
      ...custoHoje !== void 0 ? { custoHoje } : {},
      ...custoTotal !== void 0 ? { custoTotal } : {}
    };
  }
  resumo(id) {
    const d = this.detalhe(id);
    if (!d) return void 0;
    return { hoje: totalDe(d.hoje), ...d.contexto ? { contexto: d.contexto } : {}, ...d.parcial ? { parcial: true } : {} };
  }
  /** Esquece leitores parados há muito tempo (sessão que saiu da sala). */
  podar(maxIdadeMs = 15 * 6e4) {
    const now = this.agora();
    for (const [f, e] of this.leitores) if (now - e.usadoEm > maxIdadeMs) this.leitores.delete(f);
    for (const [id, a] of this.arquivos) if (now - a.em > maxIdadeMs) this.arquivos.delete(id);
  }
};

// server/dia.ts
var PAUSA_MS = 5 * 6e4;
var EDIT_TOOLS2 = /* @__PURE__ */ new Set(["Edit", "Write", "NotebookEdit", "MultiEdit"]);
var AGENT_TOOLS2 = /* @__PURE__ */ new Set(["Agent", "Task"]);
var acumuladoVazio = () => ({
  eventos: [],
  ferramentas: /* @__PURE__ */ new Set(),
  arquivos: /* @__PURE__ */ new Set(),
  agentes: /* @__PURE__ */ new Set(),
  madrugador: false,
  coruja: false,
  gitPendentes: /* @__PURE__ */ new Map(),
  commits: /* @__PURE__ */ new Set()
});
var GIT = /\bgit\s+(commit|push)\b/i;
var formatosHora = /* @__PURE__ */ new Map();
function horaLocal(ms, fuso = FUSO) {
  let f = formatosHora.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: fuso, hour: "2-digit", hourCycle: "h23" });
    formatosHora.set(fuso, f);
  }
  return Number(f.format(new Date(ms))) % 24;
}
function chaveDoArquivo(p) {
  const s = p.replace(/\\/g, "/");
  return /^[a-z]:\//i.test(s) ? s.toLowerCase() : s;
}
function anotarLinha(raw, porDia, fuso = FUSO) {
  if (!raw || raw.type !== "assistant" && raw.type !== "user") return false;
  const ts = typeof raw.timestamp === "string" ? Date.parse(raw.timestamp) || 0 : 0;
  if (!ts) return false;
  const dia2 = diaLocal(ts, fuso);
  let a = porDia.get(dia2);
  if (!a) {
    a = acumuladoVazio();
    porDia.set(dia2, a);
  }
  a.eventos.push(ts);
  const h = horaLocal(ts, fuso);
  if (h < 7) a.madrugador = true;
  if (h >= 22) a.coruja = true;
  if (raw.type === "assistant" && Array.isArray(raw.message?.content)) {
    for (const b of raw.message.content) {
      if (b?.type !== "tool_use" || typeof b.id !== "string") continue;
      const nome = String(b.name ?? "");
      a.ferramentas.add(b.id);
      if (AGENT_TOOLS2.has(nome)) a.agentes.add(b.id);
      if (EDIT_TOOLS2.has(nome)) {
        const f = b.input?.file_path ?? b.input?.notebook_path;
        if (typeof f === "string" && f) a.arquivos.add(chaveDoArquivo(f));
      }
      if (typeof b.input?.command === "string" && GIT.test(b.input.command)) a.gitPendentes.set(b.id, { nome, input: b.input });
    }
  }
  if (raw.type === "user" && Array.isArray(raw.message?.content)) {
    for (const b of raw.message.content) {
      if (b?.type !== "tool_result" || typeof b.tool_use_id !== "string") continue;
      for (const outro of porDia.values()) {
        const p = outro.gitPendentes.get(b.tool_use_id);
        if (!p) continue;
        outro.gitPendentes.delete(b.tool_use_id);
        const c = comemoracaoDe(p.nome, p.input, b);
        if (c === "commit" || c === "push") a.commits.add(b.tool_use_id);
        break;
      }
    }
  }
  return true;
}
function numerosDoDia(acs) {
  const ts = acs.flatMap((a) => a.eventos).sort((x, y) => x - y);
  let ativoMs = 0;
  let seq = 0;
  let maiorSequenciaMs = 0;
  for (let i = 1; i < ts.length; i++) {
    const gap = ts[i] - ts[i - 1];
    if (gap < PAUSA_MS) {
      ativoMs += gap;
      seq += gap;
      if (seq > maiorSequenciaMs) maiorSequenciaMs = seq;
    } else seq = 0;
  }
  const uniao = (k) => {
    const s = /* @__PURE__ */ new Set();
    for (const a of acs) for (const v of a[k]) s.add(v);
    return s.size;
  };
  return {
    ferramentas: uniao("ferramentas"),
    arquivos: uniao("arquivos"),
    agentes: uniao("agentes"),
    ativoMs,
    maiorSequenciaMs,
    madrugador: acs.some((a) => a.madrugador),
    coruja: acs.some((a) => a.coruja),
    ...ts.length ? { primeiroEm: ts[0], ultimoEm: ts[ts.length - 1] } : {},
    ...uniao("commits") ? { commits: uniao("commits") } : {}
  };
}
var LeitorDoDia = class extends LeitorJsonl {
  porDia = /* @__PURE__ */ new Map();
  /** a primeira linha lida (ms) */
  primeiroTs = 0;
  fuso;
  constructor(file, janela2 = JANELA_BYTES, fuso = FUSO) {
    super(file, janela2);
    this.fuso = fuso;
  }
  linha(raw) {
    const ok = anotarLinha(raw, this.porDia, this.fuso);
    if (ok) {
      const ts = Date.parse(raw.timestamp);
      if (!this.primeiroTs || ts < this.primeiroTs) this.primeiroTs = ts;
    }
    return ok;
  }
  zerar() {
    super.zerar();
    this.porDia.clear();
    this.primeiroTs = 0;
  }
  /** Esquece os dias antes de `dia` (AAAA-MM-DD). */
  esquecerAntesDe(dia2) {
    for (const k of this.porDia.keys()) if (k < dia2) this.porDia.delete(k);
  }
};
var Dia = class {
  leitores = /* @__PURE__ */ new Map();
  arquivos = /* @__PURE__ */ new Map();
  fuso;
  janela;
  agora;
  subMs;
  fontes;
  constructor(fontes, o = {}) {
    this.fontes = fontes;
    this.fuso = o.fuso ?? FUSO;
    this.janela = o.janela ?? JANELA_BYTES;
    this.agora = o.agora ?? Date.now;
    this.subMs = o.subagentesMs ?? 5e3;
  }
  /** O dia de hoje no fuso (AAAA-MM-DD). */
  hoje() {
    return diaLocal(this.agora(), this.fuso);
  }
  leitor(file, now, dia2) {
    let e = this.leitores.get(file);
    if (!e) {
      e = { leitor: new LeitorDoDia(file, this.janela, this.fuso), usadoEm: now };
      this.leitores.set(file, e);
    }
    e.usadoEm = now;
    e.leitor.atualizar();
    e.leitor.esquecerAntesDe(dia2);
    return e.leitor;
  }
  arquivosDe(id, now) {
    const c = this.arquivos.get(id);
    if (c && now - c.em < this.subMs) return c.v;
    const v = this.fontes.arquivosDeUso(id);
    this.arquivos.set(id, { em: now, v });
    return v;
  }
  daSessao(id) {
    const now = this.agora();
    const arq = this.arquivosDe(id, now);
    if (!arq) return null;
    const dia2 = diaLocal(now, this.fuso);
    const principal = this.leitor(arq.principal, now, dia2);
    const todos = [principal, ...arq.subagentes.map((s) => this.leitor(s.file, now, dia2))];
    const acs = todos.map((l) => l.porDia.get(dia2)).filter((a) => !!a);
    const parcial = !principal.inteiro && !!principal.primeiroTs && diaLocal(principal.primeiroTs, this.fuso) >= dia2;
    return { sessionId: id, ...numerosDoDia(acs), parcial };
  }
  /** Esquece leitores parados há muito tempo (sessão que saiu da sala). */
  podar(maxIdadeMs = 15 * 6e4) {
    const now = this.agora();
    for (const [f, e] of this.leitores) if (now - e.usadoEm > maxIdadeMs) this.leitores.delete(f);
    for (const [id, a] of this.arquivos) if (now - a.em > maxIdadeMs) this.arquivos.delete(id);
  }
};

// server/escolherPasta.ts
import { execFile as execFile2 } from "node:child_process";
var ESCOLHER_PASTA_MS = 5 * 6e4;
var TITULO_JANELA = "Pasta da conversa nova";
var SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms",
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
  "$tela = [System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position).WorkingArea",
  "$dono = New-Object System.Windows.Forms.Form",
  "$dono.TopMost = $true",
  "$dono.ShowInTaskbar = $false",
  "$dono.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None",
  "$dono.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual",
  "$dono.Size = New-Object System.Drawing.Size(1, 1)",
  "$dono.Location = New-Object System.Drawing.Point(($tela.X + [int]($tela.Width / 2)), ($tela.Y + [int]($tela.Height / 3)))",
  "$dono.Opacity = 0.01",
  "$dono.Show()",
  "$dono.Activate()",
  "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
  `$d.Description = '${TITULO_JANELA}'`,
  "$d.ShowNewFolderButton = $true",
  "if ($d.ShowDialog($dono) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }",
  "$dono.Close()"
].join("; ");
var SCRIPT_MAC = ["activate", `POSIX path of (choose folder with prompt "${TITULO_JANELA}")`];
function janelasDoSistema(plataforma) {
  if (plataforma === "win32")
    return [
      {
        cmd: "powershell.exe",
        args: ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT],
        // o PowerShell não sai com erro ao cancelar: só não escreve nada
        cancelou: () => false,
        windowsHide: true
      }
    ];
  if (plataforma === "darwin")
    return [{ cmd: "osascript", args: SCRIPT_MAC.flatMap((l) => ["-e", l]), cancelou: (c, err) => c === 1 || /User canceled|-128/i.test(err) }];
  return [
    // zenity e kdialog saem com 1 ao cancelar, sem escrever nada
    { cmd: "zenity", args: ["--file-selection", "--directory", `--title=${TITULO_JANELA}`], cancelou: (c) => c === 1 },
    { cmd: "kdialog", args: ["--getexistingdirectory", ".", "--title", TITULO_JANELA], cancelou: (c) => c === 1 }
  ];
}
function lerEscolha(stdout) {
  const t = stdout.replace(/^﻿/, "").trim();
  if (!t) return null;
  return t.length > 1 && t.endsWith("/") ? t.replace(/\/+$/, "") || "/" : t;
}
var SemJanelaDePastas = class extends Error {
  constructor() {
    super("n\xE3o h\xE1 janela de pastas neste computador");
    this.name = "SemJanelaDePastas";
  }
};
var rodarReal = (j, timeoutMs) => {
  let filho = null;
  const saida = new Promise((resolve2) => {
    filho = execFile2(j.cmd, j.args, { windowsHide: !!j.windowsHide, timeout: timeoutMs, encoding: "utf8" }, (err, stdout, stderr) => {
      const code = err?.code;
      resolve2({ codigo: err ? typeof code === "number" ? code : null : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), naoExiste: code === "ENOENT" });
    });
  });
  return { kill: () => void filho?.kill(), saida };
};
var atual = null;
async function escolherPasta(plataforma = process.platform, rodar = rodarReal) {
  if (atual) {
    atual.substituida = true;
    atual.kill();
  }
  const esta = { kill: () => {
  }, substituida: false };
  atual = esta;
  try {
    for (const j of janelasDoSistema(plataforma)) {
      const r = rodar(j, ESCOLHER_PASTA_MS);
      esta.kill = r.kill;
      const s = await r.saida;
      if (esta.substituida) return null;
      if (s.naoExiste && plataforma !== "win32" && plataforma !== "darwin") continue;
      if (s.codigo === 0) return lerEscolha(s.stdout);
      if (j.cancelou(s.codigo, s.stderr)) return null;
      throw new Error("a janela de pastas n\xE3o abriu");
    }
    throw new SemJanelaDePastas();
  } finally {
    if (atual === esta) atual = null;
  }
}

// server/mural.ts
import { randomUUID as randomUUID3 } from "node:crypto";
import { mkdirSync as mkdirSync6, readFileSync as readFileSync8, renameSync as renameSync4, writeFileSync as writeFileSync6 } from "node:fs";
import { dirname as dirname5 } from "node:path";
var MAX_BILHETE = 280;
var MAX_BILHETES = 30;
var CORES_BILHETE = 5;
var PROIBIDOS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;
function validarBilhete(raw) {
  if (typeof raw !== "string") return { ok: false, erro: "escreva o bilhete" };
  const texto = raw.replace(/\r\n?/g, "\n").trim();
  if (!texto) return { ok: false, erro: "escreva o bilhete" };
  if (PROIBIDOS.test(texto)) return { ok: false, erro: "o bilhete tem um caractere que n\xE3o d\xE1 para pregar" };
  if ([...texto].length > MAX_BILHETE) return { ok: false, erro: `bilhete maior que ${MAX_BILHETE} caracteres` };
  return { ok: true, texto };
}
function validarCor(raw) {
  if (raw === void 0) return 0;
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw < CORES_BILHETE ? raw : null;
}
var UUID5 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function bilheteDoDisco(v) {
  if (!v || typeof v !== "object") return null;
  const b = v;
  if (typeof b.id !== "string" || !UUID5.test(b.id)) return null;
  const t = validarBilhete(b.texto);
  if (!t.ok || t.texto !== b.texto) return null;
  const cor = validarCor(b.cor);
  if (cor === null || typeof b.criadoEm !== "number" || !Number.isFinite(b.criadoEm)) return null;
  const out = { id: b.id, texto: t.texto, cor, criadoEm: b.criadoEm };
  if (b.entregue !== void 0) {
    const e = b.entregue;
    if (!e || typeof e !== "object" || typeof e.sessionId !== "string" || !UUID5.test(e.sessionId)) return null;
    if (typeof e.nome !== "string" || typeof e.replyId !== "string" || typeof e.em !== "number") return null;
    out.entregue = { sessionId: e.sessionId.toLowerCase(), nome: e.nome.slice(0, 80), replyId: e.replyId, em: e.em };
  }
  return out;
}
function lerMural(json) {
  if (!json || typeof json !== "object" || json.versao !== 1 || !Array.isArray(json.bilhetes)) return [];
  const out = [];
  const vistos = /* @__PURE__ */ new Set();
  for (const v of json.bilhetes) {
    const b = bilheteDoDisco(v);
    if (b && !vistos.has(b.id)) {
      vistos.add(b.id);
      out.push(b);
    }
  }
  return out.slice(-MAX_BILHETES);
}
var Mural = class {
  bilhetes = [];
  arquivo;
  agora;
  /** Sem `arquivo`, fica só na memória (testes). */
  constructor(arquivo, agora = Date.now) {
    this.arquivo = arquivo;
    this.agora = agora;
    if (!arquivo) return;
    try {
      this.bilhetes = lerMural(JSON.parse(readFileSync8(arquivo, "utf8")));
    } catch {
    }
  }
  lista() {
    return this.bilhetes.map((b) => ({ ...b, ...b.entregue ? { entregue: { ...b.entregue } } : {} }));
  }
  pregar(textoRaw, corRaw) {
    const t = validarBilhete(textoRaw);
    if (!t.ok) return t;
    const cor = validarCor(corRaw);
    if (cor === null) return { ok: false, erro: "cor fora do formato" };
    const bilhete = { id: randomUUID3(), texto: t.texto, cor, criadoEm: this.agora() };
    this.bilhetes.push(bilhete);
    while (this.bilhetes.length > MAX_BILHETES) this.bilhetes.shift();
    this.salvar();
    return { ok: true, bilhete: { ...bilhete } };
  }
  tirar(id) {
    const i = this.bilhetes.findIndex((b) => b.id === id);
    if (i < 0) return false;
    this.bilhetes.splice(i, 1);
    this.salvar();
    return true;
  }
  achar(id) {
    return typeof id === "string" ? this.bilhetes.find((b) => b.id === id) : void 0;
  }
  /** Marca como entregue (quem chama já conferiu a resposta na fila). Já entregue: não muda. */
  marcarEntregue(id, e) {
    const b = this.achar(id);
    if (!b || b.entregue) return null;
    b.entregue = { ...e, nome: e.nome.slice(0, 80), em: this.agora() };
    this.salvar();
    return { ...b, entregue: { ...b.entregue } };
  }
  salvar() {
    if (!this.arquivo) return;
    try {
      mkdirSync6(dirname5(this.arquivo), { recursive: true, mode: 448 });
      const tmp = `${this.arquivo}.${process.pid}.tmp`;
      const corpo = { versao: 1, bilhetes: this.bilhetes };
      writeFileSync6(tmp, JSON.stringify(corpo) + "\n", { encoding: "utf8", mode: 384 });
      renameSync4(tmp, this.arquivo);
    } catch (err) {
      console.error("[sala] n\xE3o gravei o mural:", err?.name ?? "Error");
    }
  }
};

// server/index.ts
var HOST = "127.0.0.1";
var argPorta = process.argv.indexOf("--porta");
var PORT = Number((argPorta > 0 ? process.argv[argPorta + 1] : "") || process.env.SALA_PORT || process.env.PORT || 4777);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  console.error("[sala] porta inv\xE1lida (use 1024 a 65535)");
  process.exit(2);
}
function pastaDoFront() {
  for (const rel of ["./web/", "../web/dist/"]) {
    const p = normalize2(fileURLToPath2(new URL(rel, import.meta.url)));
    if (existsSync3(join10(p, "index.html"))) return p;
  }
  return normalize2(fileURLToPath2(new URL("../web/dist/", import.meta.url)));
}
var ANEXOS_DIR = join10(TOKEN_DIR, "anexos");
var MODO_NOVA = modoNova(true);
var store = new SessionStore();
var consumo = new Consumo(store);
setInterval(() => consumo.podar(), 5 * 6e4).unref();
var dia = new Dia(store);
setInterval(() => dia.podar(), 5 * 6e4).unref();
var app = createApp({
  host: HOST,
  port: PORT,
  token: ensureToken(),
  store,
  ponte: new Ponte(),
  allowlist: new Allowlist(ALLOWLIST_FILE),
  dist: pastaDoFront(),
  loadConfig,
  saveConfig,
  contactsFile: join10(TOKEN_DIR, `ponte-contatos-${PORT}.json`),
  queueFile: join10(TOKEN_DIR, `fila-${PORT}.json`),
  anexosDir: ANEXOS_DIR,
  userSkills: () => readUserSkills(),
  consumo,
  dia,
  userAgents: () => readUserAgents(),
  allowlistFile: ALLOWLIST_FILE,
  ...MODO_NOVA === "app" ? { abrirLink: (url) => abrirLink(url) } : { novaPeloTerminal: true },
  // a janela de pastas do sistema (Explorer, Finder, zenity ou kdialog)
  escolherPasta: () => escolherPasta(),
  mural: new Mural(join10(TOKEN_DIR, `mural-${PORT}.json`)),
  versao: VERSAO,
  desligar: () => desligar()
});
purgeAttachments(ANEXOS_DIR);
setInterval(() => purgeAttachments(ANEXOS_DIR), 60 * 6e4).unref();
var server = createServer((req, res) => void app.handler(req, res));
store.on("change", () => {
  app.verificarNova();
  app.pushSessions();
});
store.start();
setInterval(app.tick, 2e3).unref();
server.on("error", (err) => {
  console.error(`[sala] n\xE3o consegui escutar em ${HOST}:${PORT}: ${err.code ?? err.name}`);
  process.exit(err.code === "EADDRINUSE" ? 3 : 1);
});
server.listen(PORT, HOST, () => {
  console.log(
    `[sala] Sala dos Claudinhos ${VERSAO} em http://${HOST}:${PORT} (${app.visibleSessions().length} com ponte, ${store.getSnapshot().length} sess\xF5es locais)`
  );
});
function desligar() {
  store.stop();
  app.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, desligar);
