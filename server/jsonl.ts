// Leitura incremental de um arquivo JSONL (transcript do Claude Code).
//
// Na primeira vez lê só o final (a janela); depois, só o que cresceu desde o último byte lido. Nada é
// relido. Cada linha completa vira um objeto e vai para `linha()`, que a subclasse implementa.

import { closeSync, openSync, readSync } from 'node:fs';
import { safeStat } from './files.ts';

// deno-lint-ignore no-explicit-any
export type Json = any;

export abstract class LeitorJsonl {
  /** primeiro byte do arquivo coberto pela leitura (0 = arquivo inteiro) */
  inicio = -1;
  /** próximo byte a ler */
  offset = 0;
  /** quantos bytes foram lidos no total (para os testes conferirem que nada é relido) */
  bytesLidos = 0;
  private tamanho = -1;
  private mtime = -1;
  readonly file: string;
  protected janela: number;

  constructor(file: string, janela: number) {
    this.file = file;
    this.janela = janela;
  }

  /** Uma linha nova do arquivo; devolve true quando ela mudou alguma coisa. */
  protected abstract linha(raw: Json): boolean;

  /** O arquivo foi reescrito ou truncado: esquece o que leu. */
  protected zerar(): void {
    this.inicio = -1;
    this.offset = 0;
  }

  /** Lê o que é novo. Devolve true quando algo mudou. */
  atualizar(): boolean {
    const st = safeStat(this.file);
    if (!st) return false;
    if (st.size === this.tamanho && st.mtimeMs === this.mtime) return false;
    this.tamanho = st.size;
    this.mtime = st.mtimeMs;
    if (st.size < this.offset) this.zerar(); // arquivo reescrito ou truncado: começa de novo
    if (st.size === this.offset) return false;
    let start = this.offset;
    let cortado = false;
    if (this.inicio < 0 || st.size - start > this.janela) {
      // primeira vez (ou cresceu demais de uma vez): só o final
      start = Math.max(this.offset, st.size - this.janela);
      cortado = start > 0 && start !== this.offset;
      if (this.inicio < 0) this.inicio = start;
    }
    const n = st.size - start;
    const buf = Buffer.alloc(n);
    const fd = openSync(this.file, 'r');
    try {
      readSync(fd, buf, 0, n, start);
    } finally {
      closeSync(fd);
    }
    this.bytesLidos += n;
    // só linhas completas: a última pode estar sendo escrita
    const fim = buf.lastIndexOf(0x0a);
    if (fim < 0) {
      if (cortado) this.offset = start; // nenhuma linha inteira ainda; tenta de novo
      return false;
    }
    let texto = buf.subarray(0, fim + 1).toString('utf8');
    if (cortado) texto = texto.slice(texto.indexOf('\n') + 1); // a primeira linha começou antes da janela
    this.offset = start + fim + 1;
    let mudou = false;
    for (const linha of texto.split('\n')) {
      if (!linha || linha[0] !== '{') continue;
      let raw: Json;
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
  get inteiro(): boolean {
    return this.inicio === 0;
  }
}
