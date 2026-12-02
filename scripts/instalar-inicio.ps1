# Faz a Sala dos Claudinhos subir sozinha quando o Windows inicia (sem admin): põe um atalho
# escondido na pasta Inicializar do usuário que roda scripts\sala-sempre.ps1, e já liga agora.
#   powershell -ExecutionPolicy Bypass -File scripts\instalar-inicio.ps1            instala e liga
#   powershell -ExecutionPolicy Bypass -File scripts\instalar-inicio.ps1 -Remover   tira do início

param([switch]$Remover)

$vigia = Join-Path $PSScriptRoot 'sala-sempre.ps1'
$inicio = [Environment]::GetFolderPath('Startup')
$atalho = Join-Path $inicio 'Sala dos Claudinhos.lnk'

if ($Remover) {
  if (Test-Path $atalho) { Remove-Item $atalho -Force }
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*sala-sempre.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  'A sala não sobe mais sozinha. (O servidor que estiver no ar continua até você fechar.)'
  exit 0
}

$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut($atalho)
$lnk.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$lnk.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$vigia`""
$lnk.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$lnk.WindowStyle = 7
$lnk.Description = 'Sala dos Claudinhos em http://localhost:4777'
$lnk.Save()

Start-Process -FilePath $lnk.TargetPath -ArgumentList $lnk.Arguments -WorkingDirectory $lnk.WorkingDirectory -WindowStyle Hidden
"Pronto: a sala sobe sozinha com o Windows. Atalho em $atalho"
