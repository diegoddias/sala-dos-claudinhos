# Mantém a Sala dos Claudinhos no ar, fora de qualquer conversa do Claude.
# Roda escondido pela pasta Inicializar do Windows (scripts\instalar-inicio.ps1). Se o servidor
# cair, sobe de novo depois de 5 s. Se a porta já estiver em uso (outra sala no ar), só espera.
# O log fica em %USERPROFILE%\.sala-dos-claudinhos\sala.log (sem conteúdo de conversa).

$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $env:USERPROFILE '.sala-dos-claudinhos'
New-Item -ItemType Directory -Force $dir | Out-Null
$log = Join-Path $dir 'sala.log'
$porta = 4777

function Escreve($msg) {
  # o log não cresce sem fim: passa de 1 MB, recomeça
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Remove-Item $log -Force }
  Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $msg) -Encoding utf8
}

# uma vigia só: outra cópia deste script já rodando, sai
$eu = $PID
$outras = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.ProcessId -ne $eu -and $_.CommandLine -like '*sala-sempre.ps1*' }
if ($outras) { exit 0 }

Set-Location $repo
Escreve "vigia ligada em $repo"
$construiu = $false
while ($true) {
  $ocupada = Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue
  if ($ocupada) {
    Start-Sleep -Seconds 30
    continue
  }
  if (-not $construiu) {
    Escreve 'construindo a página'
    & npm.cmd run build 2>&1 | Out-File -FilePath $log -Append -Encoding utf8
    $construiu = $true
  }
  Escreve 'subindo o servidor'
  & node.exe server/index.ts 2>&1 | Out-File -FilePath $log -Append -Encoding utf8
  Escreve "servidor saiu (código $LASTEXITCODE); sobe de novo em 5 s"
  Start-Sleep -Seconds 5
}
