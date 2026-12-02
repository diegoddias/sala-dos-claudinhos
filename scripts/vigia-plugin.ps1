# Vigia do "sempre no ar" do plugin sala-dos-claudinhos (Windows).
# O comando /sala-dos-claudinhos sempre copia este arquivo para %USERPROFILE%\.sala-dos-claudinhos\vigia.ps1
# e põe um atalho escondido na pasta Inicializar. A cada volta a vigia lê servidor.json (o node, o
# servidor do plugin e a porta, regravados pelo plugin a cada versão): se a sala caiu, sobe de novo
# em 5 s; se a porta está em uso (a sala no ar), só espera. Log em sala.log, sem conteúdo de conversa.

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $dir 'sala.log'
$conf = Join-Path $dir 'servidor.json'

function Escreve($msg) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Remove-Item $log -Force }
  Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} vigia: {1}" -f (Get-Date), $msg) -Encoding utf8
}

# uma vigia só por pasta (trava pelo nome; a linha de comando de quem a iniciou também cita este arquivo)
$trava = New-Object System.Threading.Mutex($false, ('Local\SalaDosClaudinhosVigia_' + ($dir -replace '[^A-Za-z0-9]', '_')))
if (-not $trava.WaitOne(0)) { exit 0 }

Escreve 'ligada'
while ($true) {
  try { $s = Get-Content -Raw -Path $conf -Encoding utf8 | ConvertFrom-Json } catch { $s = $null }
  if (-not $s -or -not (Test-Path $s.node) -or -not (Test-Path $s.servidor)) {
    # plugin desinstalado ou atualizado sem rodar ainda: espera o plugin regravar servidor.json
    Start-Sleep -Seconds 60
    continue
  }
  $porta = [int]$s.porta
  if (Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue) {
    Start-Sleep -Seconds 30
    continue
  }
  Escreve "subindo a sala $($s.versao) na porta $porta"
  $env:SALA_PORT = "$porta"
  & $s.node $s.servidor --porta $porta 2>&1 | Out-File -FilePath $log -Append -Encoding utf8
  Escreve "a sala saiu (código $LASTEXITCODE); sobe de novo em 5 s"
  Start-Sleep -Seconds 5
}
