// Descobre sessões, mantém um cache pequeno do final de cada transcript e calcula o estado.

import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { watch, type FSWatcher } from 'node:fs';
import type { ChatMessage, SessionInfo, SubagentInfo } from '../shared/types.ts';
import { autoCostume } from '../shared/costume.ts';
import {
  PROJECTS_DIR,
  desktopSessionRoots,
  isDir,
  readHeadLines,
  readJson,
  readTailLines,
  safeReaddir,
  safeStat,
} from './files.ts';
import {
  collectTitleHints,
  deriveState,
  extractMessages,
  parseLines,
  snippet,
  type Entry,
  type TitleHints,
} from './transcript.ts';
import { ultimoModelo } from './ciclo.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGENT_ID = /^[A-Za-z0-9_-]{1,80}$/;

const TAIL_BYTES = 512 * 1024;
const TAIL_BYTES_MAX = 4 * 1024 * 1024;
const MESSAGES_TAIL_BYTES = 2 * 1024 * 1024;
const HEAD_BYTES = 128 * 1024;
/** sem corte: o "Chamar" oferece todo o período; a sala só mostra a lista da ponte */
const RETENTION_MS = Number.POSITIVE_INFINITY;
/** Só guardamos as entradas (memória) de sessões mexidas nesse intervalo; o estado depende do relógio. */
const KEEP_ENTRIES_MS = 8 * 3600_000;
/** Arquivo de subagente escrito há menos que isso = subagente vivo, mesmo fora do final lido. */
const SUBAGENT_FRESH_MS = 90_000;
/** Subagente em segundo plano cujo transcript não muda há mais que isso é dado como encerrado. */
const SUBAGENT_SILENT_MS = 20 * 60_000;
/** Só procura transcripts de subagente em sessões mexidas nesse intervalo. */
const SUBAGENT_SCAN_MS = 2 * 3600_000;

interface DesktopInfo {
  desktopSessionId: string;
  title?: string;
  archived: boolean;
  lastActivityAt?: number;
  awaitingPerson: boolean;
}

interface CachedSession {
  id: string;
  slug: string;
  file: string;
  size: number;
  mtime: number;
  hints: TitleHints;
  entries: Entry[] | null;
  frozen: ReturnType<typeof deriveState> | null;
  /** o modelo da última resposta do Claude (message.model) */
  model?: string;
  /** quando o transcript foi criado (birthtime; 0 quando o disco não informa) */
  birth: number;
}

interface SubagentFile {
  agentId: string;
  file: string;
  mtime: number;
  toolUseId?: string;
  description?: string;
  agentType?: string;
}

export class SessionStore extends EventEmitter {
  private cache = new Map<string, CachedSession>();
  private desktop = new Map<string, DesktopInfo>();
  private desktopFiles = new Map<string, { mtime: number; cli?: string; info?: DesktopInfo }>();
  private snapshot: SessionInfo[] = [];
  private snapshotJson = '';
  private timer: NodeJS.Timeout | null = null;
  private debounce: NodeJS.Timeout | null = null;
  private watchers: FSWatcher[] = [];

  start(pollMs = 3000): void {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), pollMs);
    const watchDir = (dir: string) => {
      try {
        const w = watch(dir, { recursive: true }, () => this.schedule());
        w.on('error', () => {
          /* o polling segue valendo */
        });
        this.watchers.push(w);
      } catch {
        /* sem watch recursivo: o polling cobre */
      }
    };
    if (isDir(PROJECTS_DIR)) watchDir(PROJECTS_DIR);
    for (const root of desktopSessionRoots()) watchDir(root);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    for (const w of this.watchers) w.close();
  }

  private schedule(): void {
    if (this.debounce) return;
    this.debounce = setTimeout(() => {
      this.debounce = null;
      this.refresh();
    }, 500);
  }

  getSnapshot(): SessionInfo[] {
    return this.snapshot;
  }

  refresh(): void {
    const now = Date.now();
    this.loadDesktopIndex();
    const seen = new Set<string>();
    for (const slug of safeReaddir(PROJECTS_DIR)) {
      const dir = join(PROJECTS_DIR, slug);
      for (const name of safeReaddir(dir)) {
        if (!name.endsWith('.jsonl')) continue;
        const id = name.slice(0, -6);
        if (!UUID.test(id)) continue;
        const file = join(dir, name);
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

    const list: SessionInfo[] = [];
    for (const c of this.cache.values()) list.push(this.toInfo(c, now));
    list.sort((a, b) => b.lastActivity - a.lastActivity);
    const json = JSON.stringify(list);
    if (json !== this.snapshotJson) {
      this.snapshot = list;
      this.snapshotJson = json;
      this.emit('change', list);
    }
  }

  private load(id: string, slug: string, file: string, size: number, mtime: number, now: number, prev?: CachedSession, birth = 0): CachedSession {
    let bytes = TAIL_BYTES;
    let entries: Entry[] = [];
    for (;;) {
      const { lines, wholeFile } = readTailLines(file, bytes);
      entries = parseLines(lines);
      const hasTalk = entries.some((e) => e.type === 'user' || e.type === 'assistant');
      if (hasTalk || wholeFile || bytes >= TAIL_BYTES_MAX) break;
      bytes *= 4; // final cheio de anexos grandes: lê mais um pouco
    }
    const hints = collectTitleHints(entries);
    if (!hints.customTitle && !hints.aiTitle && !hints.agentName) {
      hints.firstUserText = prev?.hints.firstUserText ?? collectTitleHints(parseLines(readHeadLines(file, HEAD_BYTES))).firstUserText ?? hints.firstUserText;
    }
    const keep = now - mtime <= KEEP_ENTRIES_MS;
    const model = ultimoModelo(entries) ?? prev?.model;
    return {
      ...(model ? { model } : {}),
      id,
      slug,
      file,
      size,
      mtime,
      birth: prev?.birth || birth || 0,
      hints,
      entries: keep ? entries : null,
      frozen: keep ? null : deriveState(entries, { now, fileMtime: mtime }),
    };
  }

  private toInfo(c: CachedSession, now: number): SessionInfo {
    const d = this.desktop.get(c.id);
    const derived = c.entries ? deriveState(c.entries, { now, fileMtime: c.mtime }) : c.frozen!;
    let { state, reason } = derived;
    if (d?.awaitingPerson && state !== 'DUVIDA') {
      state = 'DUVIDA';
      reason = 'o app avisa que ela espera por você';
    }
    const subagents = c.entries && now - c.mtime < SUBAGENT_SCAN_MS ? this.resolveSubagents(c, derived.subagents, now) : c.entries ? derived.subagents : [];
    const h = c.hints;
    let title = d?.title?.trim();
    let titleSource: SessionInfo['titleSource'] = 'desktop';
    if (!title && h.customTitle) [title, titleSource] = [h.customTitle, 'custom-title'];
    if (!title && h.agentName) [title, titleSource] = [h.agentName, 'agent-name'];
    if (!title && h.aiTitle) [title, titleSource] = [h.aiTitle, 'ai-title'];
    if (!title && (h.firstUserText || h.lastPrompt)) [title, titleSource] = [snippet(h.firstUserText || h.lastPrompt!, 48), 'primeira-mensagem'];
    if (!title) [title, titleSource] = [`Sessão ${c.id.slice(0, 8)}`, 'id'];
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
      ...(derived.openQuestions ? { openQuestions: derived.openQuestions } : {}),
      ...(derived.activity ? { activity: derived.activity } : {}),
      filesTouched: derived.filesTouched ?? [],
      ...(derived.ultimaRespostaEm ? { ultimaRespostaEm: Math.round(derived.ultimaRespostaEm) } : {}),
      ...(derived.navegador
        ? { navegador: { tipo: derived.navegador.tipo, em: Math.round(derived.navegador.em), ...(derived.navegador.fechou ? { fechou: true } : {}) } }
        : {}),
      ...(c.model ? { modelo: c.model } : {}),
      ...(derived.festa ? { festa: { tipo: derived.festa.tipo, em: Math.round(derived.festa.em) } } : {}),
      ...(derived.tropeco ? { tropeco: { em: Math.round(derived.tropeco.em) } } : {}),
    };
  }

  /** Liga cada subagente ao seu transcript e acrescenta os que estão sendo escritos agora. */
  private resolveSubagents(c: CachedSession, fromParent: SubagentInfo[], now: number): SubagentInfo[] {
    const files = this.subagentFiles(c);
    if (!files.length) return fromParent;
    const byTool = new Map(files.filter((f) => f.toolUseId).map((f) => [f.toolUseId!, f]));
    const byAgent = new Map(files.map((f) => [f.agentId, f]));
    const out: SubagentInfo[] = [];
    const used = new Set<string>();
    for (const s of fromParent) {
      const f = (s.agentId && byAgent.get(s.agentId)) || byTool.get(s.toolUseId);
      if (f && s.background && now - f.mtime > SUBAGENT_SILENT_MS) continue;
      if (f) used.add(f.agentId);
      out.push({ ...s, agentId: f?.agentId ?? s.agentId });
    }
    for (const f of files) {
      if (used.has(f.agentId) || now - f.mtime > SUBAGENT_FRESH_MS) continue;
      if (f.toolUseId && this.parentMentions(c, f.toolUseId)) continue; // pai já recebeu o resultado ou a notificação de fim
      out.push({ toolUseId: f.toolUseId ?? `arquivo:${f.agentId}`, agentId: f.agentId, description: f.description ?? 'subagente', agentType: f.agentType, background: true });
    }
    return out;
  }

  private parentMentions(c: CachedSession, toolUseId: string): boolean {
    return !!c.entries?.some(
      (e) => (e.type === "user" || e.type === "queue-operation") && JSON.stringify(e.raw.message?.content ?? e.raw.content ?? "").includes(toolUseId) && !JSON.stringify(e.raw.toolUseResult ?? {}).includes("async_launched"),
    );
  }

  private metaCache = new Map<string, Record<string, unknown> | null>();

  /** O .meta.json não muda depois de criado; lemos uma vez só. */
  private readMeta(p: string): Record<string, unknown> | null {
    if (!this.metaCache.has(p)) {
      const m = readJson(p) as Record<string, unknown> | null;
      if (m === null) return null; // pode ainda não existir: tenta de novo depois
      this.metaCache.set(p, m);
    }
    return this.metaCache.get(p)!;
  }

  private subagentFiles(c: CachedSession): SubagentFile[] {
    const root = join(PROJECTS_DIR, c.slug, c.id, 'subagents');
    if (!isDir(root)) return [];
    const out: SubagentFile[] = [];
    const walk = (dir: string, depth: number) => {
      for (const name of safeReaddir(dir)) {
        const p = join(dir, name);
        if (name.endsWith('.jsonl') && name.startsWith('agent-')) {
          const st = safeStat(p);
          if (!st) continue;
          const agentId = name.slice(6, -6);
          const meta = this.readMeta(p.slice(0, -6) + '.meta.json');
          out.push({
            agentId,
            file: p,
            mtime: st.mtimeMs,
            toolUseId: typeof meta?.toolUseId === 'string' ? meta.toolUseId : undefined,
            description: typeof meta?.description === 'string' ? meta.description : undefined,
            agentType: typeof meta?.agentType === 'string' ? meta.agentType : undefined,
          });
        } else if (depth < 3 && !name.includes('.') && isDir(p)) {
          walk(p, depth + 1);
        }
      }
    };
    walk(root, 0);
    return out;
  }

  private loadDesktopIndex(): void {
    const seen = new Set<string>();
    for (const root of desktopSessionRoots()) {
      for (const account of safeReaddir(root)) {
        const accDir = join(root, account);
        if (!isDir(accDir)) continue;
        for (const org of safeReaddir(accDir)) {
          const orgDir = join(accDir, org);
          if (!isDir(orgDir)) continue;
          for (const name of safeReaddir(orgDir)) {
            if (!/^local_.+\.json$/.test(name)) continue;
            const p = join(orgDir, name);
            const st = safeStat(p);
            if (!st) continue;
            seen.add(p);
            const prev = this.desktopFiles.get(p);
            if (prev && prev.mtime === st.mtimeMs) continue;
            const o = readJson(p) as Record<string, unknown> | null;
            const cli = typeof o?.cliSessionId === 'string' ? o.cliSessionId : undefined;
            const info: DesktopInfo | undefined =
              o && cli
                ? {
                    desktopSessionId: typeof o.sessionId === 'string' ? o.sessionId : `local_${cli}`,
                    title: typeof o.title === 'string' ? o.title : undefined,
                    archived: o.isArchived === true,
                    lastActivityAt: typeof o.lastActivityAt === 'number' ? o.lastActivityAt : undefined,
                    awaitingPerson: o.interruptedAwaitingPerson === true,
                  }
                : undefined;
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
  getMessages(id: string, agentId?: string): ChatMessage[] | null {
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

  private entriesRead = new Map<string, { size: number; mtime: number; entries: Entry[] }>();

  /**
   * O final do transcript, para ver o que aconteceu com os anexos: o que já está em memória ou, numa
   * sessão quieta há horas, os últimos 2 MB (relidos só se o arquivo mudar).
   */
  getEntries(id: string): Entry[] | null {
    const c = this.cache.get(id);
    if (!c) return null;
    if (c.entries) return c.entries;
    const hit = this.entriesRead.get(id);
    if (hit && hit.size === c.size && hit.mtime === c.mtime) return hit.entries;
    const entries = parseLines(readTailLines(c.file, MESSAGES_TAIL_BYTES).lines);
    this.entriesRead.set(id, { size: c.size, mtime: c.mtime, entries });
    return entries;
  }

  has(id: string): boolean {
    return this.cache.has(id);
  }

  /** Quando o transcript da sessão foi criado (ms), se o disco informa. */
  criadaEm(id: string): number | undefined {
    return this.cache.get(id)?.birth || undefined;
  }

  /** O transcript da sessão e os de todos os subagentes dela (para o consumo de tokens). */
  arquivosDeUso(id: string): { principal: string; subagentes: Array<{ agentId: string; file: string; description?: string; agentType?: string }> } | null {
    const c = this.cache.get(id);
    if (!c) return null;
    return {
      principal: c.file,
      subagentes: this.subagentFiles(c).map((f) => ({ agentId: f.agentId, file: f.file, description: f.description, agentType: f.agentType })),
    };
  }
}

