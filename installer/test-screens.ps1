# Confere as telas do instalador e do desinstalador sem instalar nada: nenhum controle pode ficar por
# cima de outro, sair da janela ou cortar o texto, nos três idiomas e em quatro escalas.
param([string]$Photos = (Join-Path $PSScriptRoot "out\telas"))

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "compile-window.ps1")
New-Item -ItemType Directory -Force -Path $Photos | Out-Null
$sizes = Join-Path $Photos "payload.ini"
[IO.File]::WriteAllLines($sizes, @("Version=1.0.0", "Build=0", "App=118000000", "Lessons=21000000", "Ffmpeg=205000000", "Whisper=80000000"))
$programs = (Join-Path $Photos "instalar.exe"), (Join-Path $Photos "desinstalar.exe")
Build-Window "Setup.cs" $programs[0] @("/resource:$sizes,payload.ini")
Build-Window "Uninstaller.cs" $programs[1] @((Join-Path $PSScriptRoot "Mover.cs"))
$bad = $false
foreach ($program in $programs) {
  $report = "$program.txt"
  $process = Start-Process $program -ArgumentList "/CONFERIR=$report", "/FOTOS=$Photos" -PassThru -Wait
  if (Test-Path $report) { Get-Content $report -Encoding UTF8 | Write-Host }
  if ($process.ExitCode -ne 0) { Write-Host "FALHOU: $program terminou com $($process.ExitCode)"; $bad = $true }
}
Write-Host "`nFluidez nesta máquina:"
$speed = Join-Path $Photos "fluidez.txt"
$measure = Start-Process $programs[0] -ArgumentList "/MEDIR=$speed" -PassThru
$null = $measure.Handle
if (-not $measure.WaitForExit(90000)) { Stop-Process -Id $measure.Id -Force; Write-Host "FALHOU: a medida não terminou"; $bad = $true }
elseif ($measure.ExitCode -ne 0) { Write-Host "FALHOU: a cena está pesada ou parou"; $bad = $true }
if (Test-Path $speed) { Get-Content $speed -Encoding UTF8 | Write-Host }
Remove-Item ($programs + $sizes) -Force
if ($bad) { throw "As telas do setup têm problemas." }
