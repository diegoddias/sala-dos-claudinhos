// Proteções do servidor local. Funções puras, testadas em test/security.test.ts.
//
// Ameaças: (1) um site qualquer aberto no navegador faz POST para 127.0.0.1 (CSRF);
// (2) DNS rebinding, em que um domínio externo passa a apontar para 127.0.0.1;
// (3) outro programa local tenta injetar prompts. Respostas:
// Host só de loopback e na porta certa; Origin/Referer, quando vierem, só da própria origem;
// cabeçalho próprio obrigatório em toda escrita (força preflight de CORS, que nunca liberamos);
// e o token secreto obrigatório em toda rota da ponte.

import { timingSafeEqual } from 'node:crypto';

export const CUSTOM_HEADER = 'x-sala';
export const TOKEN_HEADER = 'x-sala-token';
export const MAX_REPLY_CHARS = 8000;

export interface RequestLike {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface Rejection {
  status: number;
  erro: string;
}

function header(req: RequestLike, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

export function ownOrigins(port: number): string[] {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`];
}

export function hostAllowed(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  return ownOrigins(port).some((o) => o.slice(7) === h);
}

export function tokensEqual(given: string | undefined, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** null = pode seguir; senão, o motivo da recusa. */
export function checkRequest(req: RequestLike, port: number, token: string): Rejection | null {
  if (!hostAllowed(header(req, 'host'), port)) return { status: 403, erro: 'host não permitido' };

  const origins = ownOrigins(port);
  const origin = header(req, 'origin');
  if (origin !== undefined && !origins.includes(origin.toLowerCase())) return { status: 403, erro: 'origem não permitida' };
  const referer = header(req, 'referer');
  if (referer !== undefined && !origins.some((o) => referer.toLowerCase().startsWith(o + '/'))) {
    return { status: 403, erro: 'referer não permitido' };
  }

  const method = req.method.toUpperCase();
  if (method === 'OPTIONS') return { status: 403, erro: 'sem CORS por aqui' };
  const writes = method !== 'GET' && method !== 'HEAD';
  const ponte = req.path.startsWith('/api/ponte/');

  if ((writes || ponte) && header(req, CUSTOM_HEADER) !== '1') return { status: 403, erro: 'cabeçalho x-sala ausente' };
  if (writes && !(header(req, 'content-type') || '').toLowerCase().startsWith('application/json')) {
    return { status: 415, erro: 'use application/json' };
  }
  if (ponte && !tokensEqual(header(req, TOKEN_HEADER), token)) return { status: 401, erro: 'token inválido' };
  return null;
}
