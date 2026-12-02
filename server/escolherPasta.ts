// "Escolher pasta" na Conversa nova: o navegador não entrega o caminho de uma pasta, então o
// servidor (que roda neste PC) abre a janela de pastas do sistema e devolve o que a pessoa
// escolheu. Windows: a do Explorer (PowerShell). macOS: a do Finder (osascript). Linux: a do zenity
// ou, sem ele, a do kdialog. Os scripts são fixos: nada do que vem da sala entra no comando.

import { execFile } from 'node:child_process';
import type { Plataforma } from './plataforma.ts';

/** A janela fica no máximo isso aberta; depois a sala desiste (a pessoa escolhe de novo). */
export const ESCOLHER_PASTA_MS = 5 * 60_000;

/** O título da janela, igual nos três sistemas. */
export const TITULO_JANELA = 'Pasta da conversa nova';

// A janela abre por cima de tudo e no monitor onde está o mouse: uma dona pequena, TopMost e quase
// invisível, centrada nesse monitor. Sem isso ela abria atrás do navegador ou no outro monitor.
const SCRIPT = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$tela = [System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position).WorkingArea',
  '$dono = New-Object System.Windows.Forms.Form',
  '$dono.TopMost = $true',
  '$dono.ShowInTaskbar = $false',
  '$dono.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None',
  '$dono.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual',
  '$dono.Size = New-Object System.Drawing.Size(1, 1)',
  '$dono.Location = New-Object System.Drawing.Point(($tela.X + [int]($tela.Width / 2)), ($tela.Y + [int]($tela.Height / 3)))',
  '$dono.Opacity = 0.01',
  '$dono.Show()',
  '$dono.Activate()',
  '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
  `$d.Description = '${TITULO_JANELA}'`,
  '$d.ShowNewFolderButton = $true',
  'if ($d.ShowDialog($dono) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
  '$dono.Close()',
].join('; ');

// macOS: o "choose folder" do AppleScript. O activate traz o próprio osascript para a frente (sem ele
// a janela abria atrás do navegador) e não pede a permissão de automação que o System Events pediria.
// Cancelar sai com código 1 e "User canceled" (-128).
const SCRIPT_MAC = ['activate', `POSIX path of (choose folder with prompt "${TITULO_JANELA}")`];

/** Um jeito de abrir a janela: o programa, os argumentos e como reconhecer o cancelamento. */
export interface Janela {
  cmd: string;
  args: string[];
  /** quem saiu com erro ainda pode ter só cancelado (pelo código e pelo stderr) */
  cancelou: (codigo: number | null, stderr: string) => boolean;
  /** o console escondido é do Windows */
  windowsHide?: boolean;
}

/** As janelas a tentar neste sistema, na ordem (no Linux, a segunda só se a primeira não existir). */
export function janelasDoSistema(plataforma: Plataforma): Janela[] {
  if (plataforma === 'win32')
    return [
      {
        cmd: 'powershell.exe',
        args: ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
        // o PowerShell não sai com erro ao cancelar: só não escreve nada
        cancelou: () => false,
        windowsHide: true,
      },
    ];
  if (plataforma === 'darwin')
    return [{ cmd: 'osascript', args: SCRIPT_MAC.flatMap((l) => ['-e', l]), cancelou: (c, err) => c === 1 || /User canceled|-128/i.test(err) }];
  return [
    // zenity e kdialog saem com 1 ao cancelar, sem escrever nada
    { cmd: 'zenity', args: ['--file-selection', '--directory', `--title=${TITULO_JANELA}`], cancelou: (c) => c === 1 },
    { cmd: 'kdialog', args: ['--getexistingdirectory', '.', '--title', TITULO_JANELA], cancelou: (c) => c === 1 },
  ];
}

/** A saída da janela: o caminho escolhido, ou null quando a pessoa cancelou. */
export function lerEscolha(stdout: string): string | null {
  const t = stdout.replace(/^﻿/, '').trim();
  if (!t) return null;
  // o osascript termina a pasta com "/" (a raiz é só "/"): tira a barra do fim
  return t.length > 1 && t.endsWith('/') ? t.replace(/\/+$/, '') || '/' : t;
}

/** Linux sem zenity nem kdialog: a sala avisa para digitar o caminho. */
export class SemJanelaDePastas extends Error {
  constructor() {
    super('não há janela de pastas neste computador');
    this.name = 'SemJanelaDePastas';
  }
}

/** O que o programa devolveu: código (null se morreu ou estourou o tempo), saídas e se ele nem existe. */
export interface Saida {
  codigo: number | null;
  stdout: string;
  stderr: string;
  naoExiste: boolean;
}

/** Roda um programa e devolve como matá-lo e a saída. Os testes trocam por um de mentira. */
export type Rodar = (j: Janela, timeoutMs: number) => { kill: () => void; saida: Promise<Saida> };

const rodarReal: Rodar = (j, timeoutMs) => {
  let filho: ReturnType<typeof execFile> | null = null;
  const saida = new Promise<Saida>((resolve) => {
    filho = execFile(j.cmd, j.args, { windowsHide: !!j.windowsHide, timeout: timeoutMs, encoding: 'utf8' }, (err, stdout, stderr) => {
      const code = (err as { code?: unknown } | null)?.code;
      resolve({ codigo: err ? (typeof code === 'number' ? code : null) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), naoExiste: code === 'ENOENT' });
    });
  });
  return { kill: () => void filho?.kill(), saida };
};

/** a janela aberta agora: um clique novo fecha a anterior (que pode ter ficado perdida) e abre de novo */
let atual: { kill: () => void; substituida: boolean } | null = null;

/**
 * Abre a janela de pastas do sistema. Resolve com o caminho, ou null se cancelou ou foi substituída
 * por um clique novo. Rejeita com SemJanelaDePastas quando o sistema não tem nenhuma.
 */
export async function escolherPasta(plataforma: Plataforma = process.platform, rodar: Rodar = rodarReal): Promise<string | null> {
  if (atual) {
    atual.substituida = true;
    atual.kill();
  }
  const esta = { kill: () => {}, substituida: false };
  atual = esta;
  try {
    for (const j of janelasDoSistema(plataforma)) {
      const r = rodar(j, ESCOLHER_PASTA_MS);
      esta.kill = r.kill;
      const s = await r.saida;
      if (esta.substituida) return null;
      // sem o programa: no Linux tenta o próximo; no Windows e no macOS ele sempre existe, então é falha
      if (s.naoExiste && plataforma !== 'win32' && plataforma !== 'darwin') continue;
      if (s.codigo === 0) return lerEscolha(s.stdout);
      if (j.cancelou(s.codigo, s.stderr)) return null;
      throw new Error('a janela de pastas não abriu');
    }
    throw new SemJanelaDePastas();
  } finally {
    if (atual === esta) atual = null;
  }
}
