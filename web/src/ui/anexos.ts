// Anexos da caixa de resposta: escolher, arrastar ou colar; miniatura antes de enviar; sobe para
// o servidor na hora e a resposta leva os ids. As regras puras ficam em cima (testadas em
// test/anexos-web.test.ts); a classe embaixo cuida do DOM.

import { esc } from './markdown.ts';
import { EXTENSOES, MAX_FILE_BYTES, MAX_MEDIA_BYTES, dicaDe, tetoDe, tipoDe } from '../../../shared/anexos-tipos.ts';

export { EXTENSOES, MAX_FILE_BYTES, MAX_MEDIA_BYTES };
export const MAX_FILES = 5;
export const ACCEPT = EXTENSOES.map((e) => `.${e}`).join(',');

export interface FileLike {
  name: string;
  size: number;
  type: string;
}

export function extensao(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

/** Por que um arquivo não entra (null = entra). `jaTem` = quantos já estão na caixa. */
export function recusa(f: FileLike, jaTem: number): string | null {
  if (jaTem >= MAX_FILES) return `no máximo ${MAX_FILES} anexos por resposta`;
  const tipo = tipoDe(f.name);
  if (!tipo) return `${f.name}: tipo não aceito (imagens, pdf, office, texto, código, áudio, vídeo ou zip; nunca .env)`;
  if (f.size === 0) return `${f.name}: arquivo vazio`;
  const teto = tetoDe(tipo.familia);
  if (f.size > teto) return `${f.name}: maior que ${Math.round(teto / 1024 / 1024)} MB`;
  return null;
}

/** As dicas (sem repetir) do que o Claude faz com os anexos da caixa. */
export function dicasDosAnexos(nomes: readonly string[]): string[] {
  const out: string[] = [];
  for (const n of nomes) {
    const d = dicaDe(n);
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}

/** Nome para um print colado (vem sem nome ou como "image.png"). */
export function nomeDoColado(type: string, agora = new Date()): string {
  const ext = type === 'image/jpeg' ? 'jpg' : type.replace(/^image\//, '') || 'png';
  const p = (n: number) => String(n).padStart(2, '0');
  return `print-${agora.getFullYear()}${p(agora.getMonth() + 1)}${p(agora.getDate())}-${p(agora.getHours())}${p(agora.getMinutes())}${p(agora.getSeconds())}.${ext}`;
}

export function tamanho(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export async function paraBase64(file: Blob): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

type Estado = 'subindo' | 'pronto' | 'erro';

interface Item {
  key: number;
  file: File;
  nome: string;
  url?: string;
  estado: Estado;
  id?: string;
  erro?: string;
}

/**
 * Os anexos da resposta em preparo. Sobrevive aos redesenhos do crachá: `mount` liga a um novo
 * contêiner. `upload` é quem fala com o servidor.
 */
export class Anexos {
  private items: Item[] = [];
  private seq = 0;
  private el: HTMLElement | null = null;
  onChange: () => void = () => {};
  private upload: (file: File, nome: string) => Promise<{ id: string }>;
  private avisar: (msg: string) => void;
  constructor(upload: (file: File, nome: string) => Promise<{ id: string }>, avisar: (msg: string) => void) {
    this.upload = upload;
    this.avisar = avisar;
  }

  get count(): number {
    return this.items.length;
  }
  get subindo(): boolean {
    return this.items.some((i) => i.estado === 'subindo');
  }
  /** ids dos que já subiram */
  get prontos(): string[] {
    return this.items.filter((i) => i.estado === 'pronto' && i.id).map((i) => i.id!);
  }

  add(files: Iterable<File>): void {
    for (const f of files) {
      const nome = !f.name || f.name === 'image.png' ? nomeDoColado(f.type) : f.name;
      const motivo = recusa({ name: nome, size: f.size, type: f.type }, this.items.length);
      if (motivo) {
        this.avisar(motivo);
        continue;
      }
      const item: Item = { key: ++this.seq, file: f, nome, estado: 'subindo' };
      // miniatura só de imagem raster (svg pode ter script; heic o navegador não desenha)
      if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) item.url = URL.createObjectURL(f);
      this.items.push(item);
      void this.send(item);
    }
    this.render();
  }

  private async send(item: Item): Promise<void> {
    try {
      const r = await this.upload(item.file, item.nome);
      item.id = r.id;
      item.estado = 'pronto';
    } catch (err) {
      item.estado = 'erro';
      item.erro = (err as Error).message;
    }
    this.render();
  }

  remove(key: number): void {
    const i = this.items.findIndex((x) => x.key === key);
    if (i < 0) return;
    const [it] = this.items.splice(i, 1);
    if (it?.url) URL.revokeObjectURL(it.url);
    this.render();
  }

  /** Depois de enviar: limpa a caixa. */
  clear(): void {
    for (const it of this.items) if (it.url) URL.revokeObjectURL(it.url);
    this.items = [];
    this.render();
  }

  mount(el: HTMLElement | null): void {
    this.el = el;
    this.render();
  }

  private render(): void {
    const el = this.el;
    if (el?.isConnected) {
      el.hidden = this.items.length === 0;
      el.innerHTML = this.items
        .map((it) => {
          const thumb = it.url
            ? `<img src="${esc(it.url)}" alt="" />`
            : `<span class="ext">${esc(extensao(it.nome).toUpperCase())}</span>`;
          const st = it.estado === 'subindo' ? 'subindo…' : it.estado === 'erro' ? `erro: ${it.erro ?? ''}` : tamanho(it.file.size);
          return `<li class="anexo ${it.estado}" title="${esc(dicaDe(it.nome) ?? '')}">${thumb}<span class="nome" title="${esc(it.nome)}">${esc(it.nome)}</span><span class="st">${esc(st)}</span><button type="button" class="tirar" data-key="${it.key}" aria-label="Tirar ${esc(it.nome)}">✕</button></li>`;
        })
        .join('');
      const dicas = dicasDosAnexos(this.items.map((i) => i.nome));
      if (dicas.length) el.insertAdjacentHTML('beforeend', `<li class="dicas-anexos">${dicas.map((d) => esc(d)).join('<br>')}</li>`);
      el.querySelectorAll<HTMLButtonElement>('.tirar').forEach((b) => b.addEventListener('click', () => this.remove(Number(b.dataset.key))));
    }
    this.onChange();
  }
}
