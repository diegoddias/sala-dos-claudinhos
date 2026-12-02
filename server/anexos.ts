// Anexos enviados pela sala (fotos e arquivos): conferidos, guardados fora do repositório e
// apagados depois de 7 dias. O mod entrega o caminho do arquivo ao Claude, que lê com Read.
//
// Pasta: %USERPROFILE%\.sala-dos-claudinhos\anexos\<sessionId>\<uuid>-<nome-limpo>
// O conteúdo nunca vai para log. A sala pode baixar de volta um anexo da própria sessão
// (arquivoDoAnexo, com token): imagem raster abre na página; o resto, só como download.

import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { IMAGEM_SEGURA, MAX_FILE_BYTES, MAX_MEDIA_BYTES, KEEP_MS, TIPOS_ANEXO, tetoDe, type TipoAnexo } from '../shared/anexos-tipos.ts';

export { MAX_FILE_BYTES, MAX_MEDIA_BYTES, KEEP_MS };
export const MAX_FILES_PER_REPLY = 5;
/** anexos enviados ao servidor e ainda não usados numa resposta, por sessão */
export const MAX_PENDING_UPLOADS = 20;
export const MAX_NAME = 120;
/** o maior arquivo aceito, de qualquer tipo (para o limite do corpo da requisição) */
export const MAX_ANY_BYTES = Math.max(MAX_FILE_BYTES, MAX_MEDIA_BYTES);

/** extensão → tipo MIME e família (a tabela fica em shared/anexos-tipos.ts) */
export const ALLOWED: Record<string, TipoAnexo> = TIPOS_ANEXO;

export interface Anexo {
  id: string;
  nome: string;
  /** caminho absoluto no disco, para o Claude abrir com Read */
  caminho: string;
  tamanho: number;
  tipo: string;
  /** quando subiu (ms); some 7 dias depois */
  criadoEm?: number;
}

/**
 * Nome seguro: só o nome (sem pasta), sem acento, só letras, números, espaço e . _ - ( ),
 * sem ponto no começo, com uma extensão da lista. null = recusado.
 */
export function safeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(/[\\/]/).pop() ?? '';
  let name = base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._ ()-]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .replace(/\s+/g, ' ');
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  if (!ALLOWED[ext]) return null;
  let stem = name.slice(0, dot);
  if (stem.length + ext.length + 1 > MAX_NAME) stem = stem.slice(0, MAX_NAME - ext.length - 1).replace(/[\s.]+$/, '');
  if (!stem) return null;
  name = `${stem}.${ext}`;
  // nomes reservados do Windows
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) name = `_${name}`;
  return name;
}

function startsWith(buf: Buffer, bytes: number[], at = 0): boolean {
  return bytes.every((b, i) => buf[at + i] === b);
}

const latin = (buf: Buffer, a: number, b: number) => buf.subarray(a, b).toString('latin1');

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/** ISO base media (mp4, m4a, heic): "ftyp" no byte 4 e a marca logo depois. */
function ftypBrand(buf: Buffer): string | null {
  return buf.length >= 12 && latin(buf, 4, 8) === 'ftyp' ? latin(buf, 8, 12).toLowerCase() : null;
}

function isZip(buf: Buffer): boolean {
  return startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buf, [0x50, 0x4b, 0x05, 0x06]);
}

function isUtf8Text(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

/** Office aberto (docx, xlsx, pptx): um zip com [Content_Types].xml e a pasta do tipo. */
function isOffice(buf: Buffer, folder: string): boolean {
  if (!startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) return false;
  // os nomes das entradas ficam sem compressão nos cabeçalhos do zip
  const names = buf.toString('latin1');
  return names.includes('[Content_Types].xml') && names.includes(folder);
}

/**
 * O conteúdo bate com a extensão? Pelos bytes do começo (imagem, pdf, zip, office, áudio, vídeo);
 * texto e código: UTF-8 sem byte nulo; svg: texto com <svg.
 */
export function contentMatches(ext: string, buf: Buffer): boolean {
  switch (ext) {
    case 'png':
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpg':
    case 'jpeg':
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case 'gif':
      return latin(buf, 0, 6) === 'GIF87a' || latin(buf, 0, 6) === 'GIF89a';
    case 'webp':
      return latin(buf, 0, 4) === 'RIFF' && latin(buf, 8, 12) === 'WEBP';
    case 'bmp':
      return latin(buf, 0, 2) === 'BM' && buf.length > 26;
    case 'heic': {
      const brand = ftypBrand(buf);
      return brand !== null && HEIC_BRANDS.has(brand);
    }
    case 'svg':
      return isUtf8Text(buf) && /<svg[\s>]/i.test(buf.subarray(0, 64 * 1024).toString('utf8'));
    case 'pdf':
      return latin(buf, 0, 5) === '%PDF-';
    case 'zip':
      return isZip(buf);
    case 'docx':
      return isOffice(buf, 'word/');
    case 'xlsx':
      return isOffice(buf, 'xl/');
    case 'pptx':
      return isOffice(buf, 'ppt/');
    case 'mp3':
      return latin(buf, 0, 3) === 'ID3' || (buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0);
    case 'wav':
      return latin(buf, 0, 4) === 'RIFF' && latin(buf, 8, 12) === 'WAVE';
    case 'm4a':
    case 'mp4': {
      const brand = ftypBrand(buf);
      return brand !== null && !HEIC_BRANDS.has(brand);
    }
    case 'webm':
      return startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3]);
    default:
      return isUtf8Text(buf);
  }
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Confere e grava um anexo. `tipo` é o que o navegador disse; tem de bater com a extensão
 * (ou vir vazio, como alguns navegadores mandam para .md e .log).
 */
export function saveAttachment(
  dir: string,
  sessionId: string,
  nome: unknown,
  tipo: unknown,
  base64: unknown,
): { ok: true; anexo: Anexo } | { ok: false; status: number; erro: string } {
  const name = safeName(nome);
  if (!name) return { ok: false, status: 400, erro: 'tipo de arquivo não aceito (imagens, pdf, office, texto, código, áudio, vídeo ou zip)' };
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const allowed = ALLOWED[ext]!;
  if (tipo !== undefined && tipo !== '' && tipo !== allowed.mime) {
    const t = typeof tipo === 'string' ? tipo.toLowerCase() : '';
    // variações comuns que os navegadores usam para texto
    const textual = allowed.familia === 'texto' || allowed.familia === 'codigo';
    const textOk = textual && /^(text\/[a-z0-9.+-]+|application\/(json|octet-stream|xml|sql|yaml|x-yaml|javascript|x-javascript|x-python|typescript|x-typescript))$/.test(t);
    const zipOk = ext === 'zip' && /^application\/(x-zip-compressed|x-zip|octet-stream)$/.test(t);
    // o Windows às vezes não conhece o tipo e manda octet-stream; o conteúdo é conferido de qualquer jeito
    const binOk = allowed.familia !== 'imagem' && t === 'application/octet-stream';
    const mediaOk =
      (ext === 'wav' && /^audio\/(x-wav|wave|vnd\.wave)$/.test(t)) ||
      (ext === 'm4a' && /^audio\/(x-m4a|m4a)$/.test(t)) ||
      (ext === 'mp3' && t === 'audio/mp3') ||
      (ext === 'bmp' && t === 'image/x-ms-bmp') ||
      (ext === 'heic' && t === 'image/heif');
    if (!textOk && !zipOk && !binOk && !mediaOk) return { ok: false, status: 415, erro: 'o tipo do arquivo não bate com a extensão' };
  }
  if (typeof base64 !== 'string' || !base64 || base64.length % 4 !== 0 || !BASE64.test(base64)) {
    return { ok: false, status: 400, erro: 'arquivo fora do formato' };
  }
  const teto = tetoDe(allowed.familia);
  const tooBig = { ok: false as const, status: 413, erro: `arquivo maior que ${Math.round(teto / 1024 / 1024)} MB` };
  if ((base64.length / 4) * 3 > teto + 3) return tooBig;
  const buf = Buffer.from(base64, 'base64');
  if (buf.length === 0) return { ok: false, status: 400, erro: 'arquivo vazio' };
  if (buf.length > teto) return tooBig;
  if (!contentMatches(ext, buf)) return { ok: false, status: 415, erro: 'o conteúdo do arquivo não bate com a extensão' };
  const id = randomUUID();
  const folder = join(dir, sessionId.toLowerCase());
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const caminho = join(folder, `${id}-${name}`);
  writeFileSync(caminho, buf, { mode: 0o600, flag: 'wx' });
  return { ok: true, anexo: { id, nome: name, caminho, tamanho: buf.length, tipo: allowed.mime, criadoEm: Date.now() } };
}

/** Apaga anexos com mais de 7 dias e as pastas que ficarem vazias. Devolve quantos apagou. */
export function purgeAttachments(dir: string, now = Date.now(), keepMs = KEEP_MS): number {
  let removed = 0;
  let sessions: string[];
  try {
    sessions = readdirSync(dir);
  } catch {
    return 0;
  }
  for (const s of sessions) {
    const folder = join(dir, s);
    let files: string[];
    try {
      if (!statSync(folder).isDirectory()) continue;
      files = readdirSync(folder);
    } catch {
      continue;
    }
    for (const f of files) {
      const file = join(folder, f);
      try {
        const st = statSync(file);
        if (st.isFile() && now - st.mtimeMs > keepMs) {
          unlinkSync(file);
          removed++;
        }
      } catch {
        /* sumiu no meio */
      }
    }
    try {
      if (readdirSync(folder).length === 0) rmdirSync(folder);
    } catch {
      /* não vazia ou em uso */
    }
  }
  return removed;
}

/**
 * Onde está, e com que cabeçalhos servir, um anexo que a sala quer abrir de volta. Só um arquivo
 * dentro de <dir>/<sessionId>/ com o nome <id>-<nome> que o servidor gravou; qualquer outra coisa
 * (caminho fora da pasta, nome que não bate, arquivo que já sumiu): null.
 *
 * Imagem raster (png, jpg, webp, gif, bmp) vai inline com o tipo dela; todo o resto, inclusive svg e
 * html, vai como download (`Content-Disposition: attachment`, `application/octet-stream`). Sempre com
 * CSP `sandbox` e nosniff: nada do anexo roda na origem da sala.
 */
export function arquivoDoAnexo(
  dir: string,
  sessionId: string,
  anexo: Pick<Anexo, 'id' | 'nome' | 'caminho'>,
): { caminho: string; tamanho: number; headers: Record<string, string> } | null {
  const name = safeName(anexo.nome);
  if (!name || name !== anexo.nome || !/^[0-9a-f-]{36}$/i.test(anexo.id)) return null;
  const folder = resolve(dir, sessionId.toLowerCase());
  const expected = join(folder, `${anexo.id}-${name}`);
  const given = resolve(anexo.caminho);
  if (given.toLowerCase() !== expected.toLowerCase() || dirname(given).toLowerCase() !== folder.toLowerCase()) return null;
  let real: string;
  let size: number;
  try {
    real = realpathSync(given);
    const st = statSync(real);
    if (!st.isFile()) return null;
    size = st.size;
  } catch {
    return null;
  }
  // um link simbólico apontando para fora da pasta não passa
  if (dirname(real).toLowerCase() !== realpathSync(folder).toLowerCase()) return null;
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const inline = IMAGEM_SEGURA.has(ext);
  const ascii = name.replace(/[^A-Za-z0-9._ ()-]/g, '_');
  return {
    caminho: real,
    tamanho: size,
    headers: {
      'content-type': inline ? ALLOWED[ext]!.mime : 'application/octet-stream',
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"`,
      'content-length': String(size),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cross-origin-resource-policy': 'same-origin',
    },
  };
}
