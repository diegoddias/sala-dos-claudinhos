// Acesso a disco, sempre só leitura nos arquivos do Claude.

import { openSync, readSync, closeSync, statSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { splitCompleteLines } from './transcript.ts';

export const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
export const PROJECTS_DIR = join(CLAUDE_DIR, 'projects');

/** Pastas do app desktop (%APPDATA%\Claude*\claude-code-sessions). */
export function desktopSessionRoots(): string[] {
  const appData = process.env.APPDATA;
  if (!appData) return [];
  const roots: string[] = [];
  for (const name of safeReaddir(appData)) {
    if (!/^Claude/i.test(name)) continue;
    const dir = join(appData, name, 'claude-code-sessions');
    if (isDir(dir)) roots.push(dir);
  }
  return roots;
}

export function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function safeStat(p: string) {
  try {
    return statSync(p);
  } catch {
    return null;
  }
}

export function readJson(p: string): unknown {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

/** Lê só o final do arquivo (até maxBytes) e devolve linhas completas. */
export function readTailLines(file: string, maxBytes: number): { lines: string[]; wholeFile: boolean } {
  const st = safeStat(file);
  if (!st) return { lines: [], wholeFile: true };
  const size = st.size;
  const n = Math.min(size, maxBytes);
  const start = size - n;
  const buf = Buffer.alloc(n);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buf, 0, n, start);
  } finally {
    closeSync(fd);
  }
  return { lines: splitCompleteLines(buf.toString('utf8'), start === 0), wholeFile: start === 0 };
}

/** Lê só o começo do arquivo (para achar a primeira mensagem). */
export function readHeadLines(file: string, maxBytes: number): string[] {
  const st = safeStat(file);
  if (!st) return [];
  const n = Math.min(st.size, maxBytes);
  const buf = Buffer.alloc(n);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buf, 0, n, 0);
  } finally {
    closeSync(fd);
  }
  const lines = buf.toString('utf8').split('\n');
  if (n < st.size) lines.pop(); // a última pode estar cortada
  return lines.map((l) => l.replace(/\r$/, '')).filter(Boolean);
}
