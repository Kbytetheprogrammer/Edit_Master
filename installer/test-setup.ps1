# Instala, abre e desinstala o setup de verdade neste Windows e confere cada resultado.
# Altera o computador: é feito para o GitHub Actions. Precisa rodar como administrador.
param([Parameter(Mandatory = $true)][string]$Setup)

$ErrorActionPreference = "Stop"
$Folder = Join-Path $env:ProgramFiles "Edit Master"
$Key = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Edit Master"
$Log = Join-Path $env:LOCALAPPDATA "Edit Master\Logs\edit-master.log"
$StartMenu = Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs\Edit Master\Edit Master.lnk"
$Desktop = Join-Path $env:PUBLIC "Desktop\Edit Master.lnk"
$Tools = "ffmpeg\ffmpeg.exe", "ffmpeg\ffprobe.exe", "whisper\whisper-cli.exe", "whisper\ggml-tiny.bin"

$SetupLog = Join-Path ([IO.Path]::GetTempPath()) "EditMaster-Setup.log"

function Assert([bool]$Condition, [string]$Message) {
  if (-not $Condition) {
    if (Test-Path $SetupLog) { Get-Content $SetupLog -Encoding UTF8 | Write-Host }
    throw "FALHOU: $Message"
  }
  Write-Host "ok  $Message"
}

function Wait-Until([scriptblock]$Condition, [int]$Seconds) {
  $limit = (Get-Date).AddSeconds($Seconds)
  while (-not (& $Condition)) {
    if ((Get-Date) -gt $limit) { return $false }
    Start-Sleep -Milliseconds 500
  }
  $true
}

function Install([string[]]$Options) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $process = Start-Process $Setup -ArgumentList (@("/S") + $Options) -PassThru -Wait
  Assert ($process.ExitCode -eq 0) ("instalação silenciosa {0} terminou com 0 em {1:N0}s (código {2})" -f ($Options -join " "), $clock.Elapsed.TotalSeconds, $process.ExitCode)
}

function Uninstall([string[]]$Options) {
  Start-Process (Join-Path $Folder "EditMasterUninstaller.exe") -ArgumentList (@("/S") + $Options) -Wait
  Assert (Wait-Until { -not (Test-Path $Folder) -and -not (Test-Path $Key) } 60) "a pasta e o registro sumiram"
  Assert (-not (Test-Path $StartMenu) -and -not (Test-Path $Desktop)) "os atalhos sumiram"
  Assert (Wait-Until { -not (Get-ChildItem ([IO.Path]::GetTempPath()) -Filter "EditMaster-*" -Directory | Where-Object { $_.Name -match "-[0-9a-f]{32}$" }) } 30) "nenhuma pasta temporária ficou para trás"
}

Write-Host "`n== Instalação completa =="
Install @()
foreach ($file in @("edit-master.exe", "uninstall.exe", "EditMasterUninstaller.exe") + ($Tools | ForEach-Object { "resources\$_" })) {
  Assert (Test-Path (Join-Path $Folder $file)) "$file instalado"
}
Assert (@(Get-ChildItem "$Folder\sons" -Filter *.ogg -Recurse).Count -eq 194) "músicas e efeitos instalados"
Assert (@(Get-ChildItem "$Folder\aulas" -Filter *.webm).Count -eq 10) "aulas em vídeo instaladas"
Assert ((Test-Path $StartMenu) -and (Test-Path $Desktop)) "atalhos do menu Iniciar e da área de trabalho"
$entry = Get-ItemProperty $Key
Assert ($entry.UninstallString -eq "`"$Folder\EditMasterUninstaller.exe`"") "o Windows abre o desinstalador próprio"
Assert ($entry.EstimatedSize -gt 50000) "tamanho registrado: $($entry.EstimatedSize) KB"

Write-Host "`n== Ferramentas instaladas =="
$media = Join-Path $env:RUNNER_TEMP "amostra.wav"
& "$Folder\resources\ffmpeg\ffmpeg.exe" -hide_banner -loglevel error -y -f lavfi -i "sine=duration=2" -ar 16000 -ac 1 $media
Assert ($LASTEXITCODE -eq 0) "ffmpeg gera áudio"
$ErrorActionPreference = "Continue"
& "$Folder\resources\whisper\whisper-cli.exe" -m "$Folder\resources\whisper\ggml-tiny.bin" -f $media -np 2>$null | Out-Null
$ErrorActionPreference = "Stop"
Assert ($LASTEXITCODE -eq 0) "whisper transcreve com o modelo incluído"

Write-Host "`n== Aplicativo =="
Remove-Item $Log -Force -ErrorAction SilentlyContinue
$app = Start-Process (Join-Path $Folder "edit-master.exe") -PassThru
$ready = Wait-Until { (Test-Path $Log) -and (Select-String -LiteralPath $Log -SimpleMatch "INTERFACE PRONTA" -Quiet) } 90
if (Test-Path $Log) { Get-Content $Log -Encoding UTF8 | Select-Object -First 40 | Write-Host }
Assert $ready "a interface foi desenhada (sem tela preta)"
Assert (-not $app.HasExited) "o aplicativo continua aberto"

Write-Host "`n== Aplicativo aberto não é fechado à força =="
$busy = Start-Process $Setup -ArgumentList "/S" -PassThru -Wait
Assert ($busy.ExitCode -eq 2) "o setup recusa instalar por cima do aplicativo aberto (código $($busy.ExitCode))"
Assert (-not $app.HasExited) "o aplicativo não foi encerrado"
[void]$app.CloseMainWindow()
if (-not $app.WaitForExit(15000)) { Stop-Process -Id $app.Id -Force; $app.WaitForExit() }

Write-Host "`n== O programa instalado testa a si mesmo =="
$report = Join-Path $env:RUNNER_TEMP "autoteste.txt"
$clock = [Diagnostics.Stopwatch]::StartNew()
$app = Start-Process (Join-Path $Folder "edit-master.exe") -ArgumentList "--autoteste", "`"$report`"" -PassThru
$null = $app.Handle # sem isto o PowerShell pode esquecer o código de saída
$finished = $app.WaitForExit(15 * 60 * 1000)
if (-not $finished) { Stop-Process -Id $app.Id -Force; $app.WaitForExit(); Get-Content $Log -Encoding UTF8 | Select-Object -Last 25 | Write-Host }
if (Test-Path $report) { Get-Content $report -Encoding UTF8 | Select-Object -First 220 | Write-Host }
Assert $finished ("o diagnóstico terminou sozinho em {0:N0}s" -f $clock.Elapsed.TotalSeconds)
Assert (Test-Path $report) "o relatório foi gravado"
Assert ($app.ExitCode -eq 0) "nenhum defeito encontrado no programa instalado (código $($app.ExitCode))"

Write-Host "`n== Atualização sem as ferramentas e sem atalho =="
Install @("/NOFFMPEG", "/NOWHISPER", "/NODESKTOP")
Assert (-not (Test-Path (Join-Path $Folder "resources"))) "FFmpeg e Whisper removidos ao desmarcar"
Assert ((Test-Path $StartMenu) -and -not (Test-Path $Desktop)) "só o atalho do menu Iniciar"

Write-Host "`n== Desinstalação mantendo as preferências =="
Uninstall @()
Assert (Test-Path (Join-Path $env:LOCALAPPDATA "com.editmaster.desktop")) "as preferências foram mantidas"

Write-Host "`n== Desinstalação apagando as preferências =="
Install @("/NOWHISPER")
Uninstall @("/DELETEDATA")
Assert (-not (Test-Path (Join-Path $env:LOCALAPPDATA "com.editmaster.desktop"))) "as preferências foram apagadas"
Assert (-not (Test-Path (Join-Path $env:LOCALAPPDATA "Edit Master"))) "os registros foram apagados"

Write-Host "`nSetup aprovado." -ForegroundColor Green
