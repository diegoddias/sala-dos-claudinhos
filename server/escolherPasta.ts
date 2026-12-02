// "Escolher pasta pelo Explorer" na Conversa nova: o navegador não entrega o caminho de uma pasta,
// então o servidor (que roda neste PC) abre a janela de pastas do Windows e devolve o que a pessoa
// escolheu. O script é fixo: nada do que vem da sala entra no comando.

import { execFile } from 'node:child_process';

/** A janela fica no máximo isso aberta; depois a sala desiste (a pessoa escolhe de novo). */
export const ESCOLHER_PASTA_MS = 5 * 60_000;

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
  "$d.Description = 'Pasta da conversa nova'",
  '$d.ShowNewFolderButton = $true',
  'if ($d.ShowDialog($dono) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
  '$dono.Close()',
].join('; ');

/** A saída do PowerShell: o caminho escolhido, ou null quando a pessoa cancelou. */
export function lerEscolha(stdout: string): string | null {
  const t = stdout.replace(/^﻿/, '').trim();
  return t ? t : null;
}

/** a janela aberta agora: um clique novo fecha a anterior (que pode ter ficado perdida) e abre de novo */
let atual: { kill: () => void; substituida: boolean } | null = null;

/** Abre a janela de pastas do Windows. Resolve com o caminho, ou null se cancelou ou foi substituída. */
export function escolherPastaWindows(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.reject(new Error('só no Windows'));
  if (atual) {
    atual.substituida = true;
    atual.kill();
  }
  return new Promise((resolve, reject) => {
    const esta = { kill: () => {}, substituida: false };
    const filho = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { windowsHide: true, timeout: ESCOLHER_PASTA_MS, encoding: 'utf8' },
      (err, stdout) => {
        if (atual === esta) atual = null;
        if (esta.substituida) return resolve(null);
        if (err) return reject(new Error('a janela de pastas não abriu'));
        resolve(lerEscolha(stdout));
      },
    );
    esta.kill = () => filho.kill();
    atual = esta;
  });
}
