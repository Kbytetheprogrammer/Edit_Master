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

Write-Host "`n== Telas do instalador =="
$screens = Join-Path $env:RUNNER_TEMP "telas.txt"
$check = Start-Process $Setup -ArgumentList "/CONFERIR=$screens" -PassThru -Wait
if (Test-Path $screens) { Get-Content $screens -Encoding UTF8 | Write-Host }
Assert ($check.ExitCode -eq 0) "nenhuma opção por cima de outra nem texto cortado (código $($check.ExitCode))"

Write-Host "`n== Instalação completa =="
Install @()
foreach ($file in @("edit-master.exe", "uninstall.exe", "EditMasterUninstaller.exe") + ($Tools | ForEach-Object { "resources\$_" })) {
  Assert (Test-Path (Join-Path $Folder $file)) "$file instalado"
}
Assert (@(Get-ChildItem "$Folder\sons" -Filter *.ogg -Recurse).Count -eq 194) "músicas e efeitos instalados"
Assert ((@(Get-ChildItem "$Folder\modelos" -Filter *.mp4).Count -eq 16) -and (@(Get-ChildItem "$Folder\modelos" -Filter *.jpg).Count -eq 32)) "modelos de vídeo instalados"
Assert (@(Get-ChildItem "$Folder\figurinhas" -Filter *.webp).Count -eq 69) "figurinhas animadas instaladas"
Assert (@(Get-ChildItem "$Folder\aulas" -Filter *.mp4).Count -eq 36) "12 aulas em vídeo, em três idiomas"
Assert (@(Get-ChildItem "$Folder\aulas" -Filter *.jpg).Count -eq 36) "capas das aulas em três idiomas"
Assert (Test-Path "$Folder\componentes\whisper-cli.exe") "o Whisper pode ser instalado depois, dentro do programa"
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

Write-Host "`n== Em segundo plano =="
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Janelas {
  delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
  public static List<string> Visiveis(int id, bool esconder) {
    List<string> found = new List<string>();
    EnumWindows(delegate(IntPtr window, IntPtr data) {
      uint owner; GetWindowThreadProcessId(window, out owner);
      if (owner != id || !IsWindowVisible(window)) return true;
      StringBuilder title = new StringBuilder(80), kind = new StringBuilder(80);
      GetWindowText(window, title, 80); GetClassName(window, kind, 80);
      if (title.Length > 0) { found.Add(title + " [" + kind + "]"); if (esconder) ShowWindow(window, 0); }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
$main = Join-Path $Folder "edit-master.exe"
Remove-Item $Log -Force -ErrorAction SilentlyContinue
$app = Start-Process $main -PassThru
Assert (Wait-Until { (Test-Path $Log) -and (Select-String -LiteralPath $Log -SimpleMatch "INTERFACE PRONTA" -Quiet) } 90) "o aplicativo abriu de novo"
Write-Host "    janelas: $([Janelas]::Visiveis($app.Id, $true) -join ', ')"
Assert (Wait-Until { [Janelas]::Visiveis($app.Id, $false).Count -eq 0 } 10) "a janela está escondida"
$clock = [Diagnostics.Stopwatch]::StartNew()
Start-Process $main | Out-Null
Assert (Wait-Until { [Janelas]::Visiveis($app.Id, $false).Count -gt 0 } 15) ("abrir de novo mostra a mesma janela em {0:N1}s" -f $clock.Elapsed.TotalSeconds)
Assert (@(Get-Process edit-master).Count -eq 1) "continua um processo só"
[void][Janelas]::Visiveis($app.Id, $true)
Assert (Wait-Until { [Janelas]::Visiveis($app.Id, $false).Count -eq 0 } 10) "a janela foi escondida outra vez"
Install @()
Assert ($app.HasExited) "o setup encerra o aplicativo que só espera em segundo plano"

Write-Host "`n== Claude abre o programa fechado =="
Get-Process edit-master -ErrorAction SilentlyContinue | Stop-Process -Force
$data = Join-Path $env:LOCALAPPDATA "com.editmaster.desktop\dados"
# O endereço de uma vez anterior: a integração estava ligada quando o programa fechou.
[IO.File]::WriteAllText((Join-Path $data "claude.json"), '{"port":1,"key":"x"}')
$how = New-Object Diagnostics.ProcessStartInfo $main, "--claude"
$how.UseShellExecute = $false; $how.RedirectStandardInput = $true; $how.RedirectStandardOutput = $true
$claude = [Diagnostics.Process]::Start($how)
$claude.StandardInput.WriteLine('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}'); $claude.StandardInput.Flush()
Assert ($claude.StandardOutput.ReadLine() -match '"edit-master"') "a conexão responde sem abrir janela"
$claude.StandardInput.WriteLine('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_project","arguments":{}}}'); $claude.StandardInput.Flush()
Assert (Wait-Until { @(Get-Process edit-master | Where-Object { $_.Id -ne $claude.Id -and [Janelas]::Visiveis($_.Id, $false).Count -gt 0 }).Count -eq 1 } 45) "um pedido do Claude abre o programa"
$opened = Get-Process edit-master | Where-Object { $_.Id -ne $claude.Id }
$opened | Stop-Process -Force; $opened | ForEach-Object { $_.WaitForExit() }
Install @()
Assert ($claude.WaitForExit(5000)) "o setup encerra a conexão que o Claude deixou aberta"
Remove-Item (Join-Path $data "claude.json") -Force -ErrorAction SilentlyContinue

Write-Host "`n== Modelo da separação de voz =="
# No computador da pessoa o próprio programa baixa este arquivo, no primeiro uso.
try {
  $model = Join-Path $env:RUNNER_TEMP "separacao"; New-Item $model -ItemType Directory -Force | Out-Null
  Invoke-WebRequest "https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2" -OutFile "$model\modelo.tar.bz2"
  & "$env:SystemRoot\System32\tar.exe" -xf "$model\modelo.tar.bz2" -C $model
  $place = Join-Path $env:LOCALAPPDATA "com.editmaster.desktop\dados\modelos\separacao"; New-Item $place -ItemType Directory -Force | Out-Null
  Copy-Item "$model\*\vocals.fp16.onnx" "$place\voz.onnx"; Copy-Item "$model\*\accompaniment.fp16.onnx" "$place\musica.onnx"
  Write-Host "ok  modelo no lugar"
} catch { Write-Host "aviso  o modelo não foi baixado: $_" }

Write-Host "`n== O programa instalado testa a si mesmo =="
$report = Join-Path $env:RUNNER_TEMP "autoteste.txt"
$clock = [Diagnostics.Stopwatch]::StartNew()
$app = Start-Process (Join-Path $Folder "edit-master.exe") -ArgumentList "--autoteste", "`"$report`"" -PassThru
$null = $app.Handle # sem isto o PowerShell pode esquecer o código de saída
$finished = $app.WaitForExit(15 * 60 * 1000)
if (-not $finished) { Stop-Process -Id $app.Id -Force; $app.WaitForExit(); Get-Content $Log -Encoding UTF8 | Select-Object -Last 25 | Write-Host }
if (Test-Path $report) { Get-Content $report -Encoding UTF8 | Select-Object -First 240 | Write-Host }
Assert $finished ("o diagnóstico terminou sozinho em {0:N0}s" -f $clock.Elapsed.TotalSeconds)
Assert (Test-Path $report) "o relatório foi gravado"
Assert ($app.ExitCode -eq 0) "nenhum defeito encontrado no programa instalado (código $($app.ExitCode))"

Write-Host "`n== Atualização sem as ferramentas e sem atalho =="
Install @("/NOFFMPEG", "/NOWHISPER", "/NOLESSONS", "/NORECORDER", "/NODESKTOP")
Assert (-not (Test-Path (Join-Path $Folder "resources"))) "FFmpeg e Whisper removidos ao desmarcar"
Assert (-not (Test-Path "$Folder\aulas")) "aulas removidas ao desmarcar"
Assert ((Get-Content "$Folder\componentes.ini") -contains "Gravador=0") "gravador de tela desligado ao desmarcar"
Assert ((Test-Path $StartMenu) -and -not (Test-Path $Desktop)) "só o atalho do menu Iniciar"

Write-Host "`n== Atualização respeita o que foi recusado =="
Install @()
Assert (-not (Test-Path (Join-Path $Folder "resources")) -and -not (Test-Path "$Folder\aulas")) "o que foi recusado não voltou sozinho"
Install @("/FFMPEG", "/LESSONS")
Assert ((Test-Path "$Folder\resources\ffmpeg\ffmpeg.exe") -and -not (Test-Path "$Folder\resources\whisper")) "só o FFmpeg voltou quando foi pedido"
Assert (@(Get-ChildItem "$Folder\aulas" -Filter *.mp4).Count -eq 36) "as aulas voltaram quando foram pedidas"

Write-Host "`n== O programa se atualiza e volta sozinho =="
# É o que o botão Atualizar faz: chama o setup com o editor ainda aberto e só depois fecha.
$app = Start-Process (Join-Path $Folder "edit-master.exe") -PassThru
Assert (Wait-Until { [Janelas]::Visiveis($app.Id, $false).Count -gt 0 } 45) "o editor está aberto antes de atualizar"
$update = Start-Process $Setup -ArgumentList "/ATUALIZAR", "/S" -PassThru; $null = $update.Handle
Start-Sleep -Seconds 4
Assert (-not $update.HasExited) "o setup espera o editor fechar"
Stop-Process -Id $app.Id -Force; $app.WaitForExit()
Assert ($update.WaitForExit(300000) -and $update.ExitCode -eq 0) "a atualização terminou bem (código $($update.ExitCode))"
Assert (Wait-Until { @(Get-Process edit-master -ErrorAction SilentlyContinue | Where-Object { [Janelas]::Visiveis($_.Id, $false).Count -gt 0 }).Count -eq 1 } 60) "o editor abriu de novo sozinho"
Get-Process edit-master | ForEach-Object { $_ | Stop-Process -Force; $_.WaitForExit() }

Write-Host "`n== Mudar o programa de lugar sem desinstalar =="
$pasta = Join-Path $env:SystemDrive "Programas do João\Edit Master"
$mudar = Join-Path $Folder "EditMasterUninstaller.exe"
Install @("/LESSONS")
$atalhos = New-Object -ComObject WScript.Shell
$novo = $atalhos.CreateShortcut($Desktop); $novo.TargetPath = Join-Path $Folder "edit-master.exe"; $novo.WorkingDirectory = $Folder; $novo.Save()
$antes = @(Get-ChildItem $Folder -Recurse -File).Count
$app = Start-Process (Join-Path $Folder "edit-master.exe") -PassThru
Assert (Wait-Until { [Janelas]::Visiveis($app.Id, $false).Count -gt 0 } 45) "o editor está aberto"
Start-Process $mudar -ArgumentList "`"/MOVER=$pasta`"", "/S" -Wait
Start-Sleep -Seconds 8
Assert (-not (Test-Path $pasta) -and -not $app.HasExited) "com o editor aberto nada muda"
Stop-Process -Id $app.Id -Force; $app.WaitForExit()
Start-Process $mudar -ArgumentList "`"/MOVER=$pasta`"", "/S" -Wait
Assert (Wait-Until { -not (Test-Path $Folder) -and (Get-ItemProperty $Key).InstallLocation -like "*$pasta*" } 120) "o programa saiu da pasta antiga e o Windows sabe da nova"
Assert (@(Get-ChildItem $pasta -Recurse -File).Count -eq $antes) "os $antes arquivos foram juntos"
$entry = Get-ItemProperty $Key
Assert ($entry.UninstallString -eq "`"$pasta\EditMasterUninstaller.exe`"" -and $entry.QuietUninstallString -like "`"$pasta\*") "Aplicativos instalados abre o desinstalador da pasta nova"
foreach ($atalho in $StartMenu, $Desktop) { Assert ($atalhos.CreateShortcut($atalho).TargetPath -eq "$pasta\edit-master.exe") "$(Split-Path $atalho) aponta para a pasta nova" }
$regras = (Get-Acl $pasta).Access | Where-Object { $_.FileSystemRights -match "Write|Modify|FullControl" -and $_.IdentityReference -match "Users|Everyone|Authenticated" }
Assert (-not $regras) "só administradores mudam os arquivos do programa"
$Folder = $pasta
Remove-Item $Log -Force -ErrorAction SilentlyContinue
$app = Start-Process (Join-Path $Folder "edit-master.exe") -PassThru
Assert (Wait-Until { (Test-Path $Log) -and (Select-String -LiteralPath $Log -SimpleMatch "INTERFACE PRONTA" -Quiet) } 90) "o programa abre na pasta nova"
Assert (Select-String -LiteralPath $Log -SimpleMatch "Programas do João\\Edit Master\\resources" -Quiet) "o FFmpeg foi encontrado na pasta nova"
Stop-Process -Id $app.Id -Force; $app.WaitForExit()
Install @()
Assert ((Test-Path "$Folder\edit-master.exe") -and -not (Test-Path (Join-Path $env:ProgramFiles "Edit Master"))) "a atualização seguinte usa a pasta nova"

Write-Host "`n== Modo desenvolvedor: prints de todas as telas =="
# A chave deste teste é inventada agora e some com o computador do teste.
$dados = Join-Path $env:LOCALAPPDATA "com.editmaster.desktop\dados"
$chave = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
$imagens = Join-Path ([Environment]::GetFolderPath("MyPictures")) "Edit Master"
function Tirar([string]$Com) {
  $app = Start-Process (Join-Path $Folder "edit-master.exe") -ArgumentList "--prints", $Com, "--idioma", "en", "--tamanho", "1600x900", "--escala", "2" -PassThru
  $null = $app.Handle
  if (-not $app.WaitForExit(4 * 60 * 1000)) { Stop-Process -Id $app.Id -Force; $app.WaitForExit(); Get-Content $Log -Encoding UTF8 | Select-Object -Last 25 | Write-Host }
  $app.ExitCode
}
Assert ((Tirar $chave) -eq 3 -and -not (Test-Path $imagens)) "sem chave neste computador, nenhuma print"
Set-Content (Join-Path $dados "modo-desenvolvedor.txt") $chave -Encoding ascii
Assert ((Tirar "$chave-errada") -eq 3 -and -not (Test-Path $imagens)) "com a chave errada, nenhuma print"
$clock = [Diagnostics.Stopwatch]::StartNew(); $code = Tirar $chave
Get-Content (Join-Path $dados "prints.txt") -Encoding UTF8 | Write-Host
$prints = @(Get-ChildItem $imagens -Filter *.png -Recurse)
New-Item installer/out/prints -ItemType Directory -Force | Out-Null; $prints | Copy-Item -Destination installer/out/prints
Assert ($code -eq 0 -and $prints.Count -eq 25) ("{0} prints em {1:N0}s (código {2})" -f $prints.Count, $clock.Elapsed.TotalSeconds, $code)
Add-Type -AssemblyName System.Drawing
foreach ($print in $prints) { $imagem = [Drawing.Image]::FromFile($print.FullName); $tamanho = "$($imagem.Width)x$($imagem.Height)"; $imagem.Dispose(); if ($tamanho -ne "3200x1800") { throw "FALHOU: $($print.Name) saiu com $tamanho" } }
Write-Host "ok  todas com 3200x1800"
# TEMPORARIO: a folha de contato das prints vai no registro para conferir de longe
try { $folha = New-Object Drawing.Bitmap 2400, 1350; $g = [Drawing.Graphics]::FromImage($folha); $g.InterpolationMode = "HighQualityBicubic"; $n = 0
foreach ($print in ($prints | Sort-Object Name)) { $imagem = [Drawing.Image]::FromFile($print.FullName); $g.DrawImage($imagem, ($n % 5) * 480, [Math]::Floor($n / 5) * 270, 480, 270); $imagem.Dispose(); $n++ }
$g.Dispose(); $memoria = New-Object IO.MemoryStream; $jpg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq "image/jpeg"; $modo = New-Object Drawing.Imaging.EncoderParameters 1; $modo.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), 70L
$folha.Save($memoria, $jpg, $modo); $texto = [Convert]::ToBase64String($memoria.ToArray()); for ($i = 0; $i -lt $texto.Length; $i += 3000) { Write-Host ("FOLHA:" + $texto.Substring($i, [Math]::Min(3000, $texto.Length - $i))) } } catch { Write-Host "sem folha: $_" }
Remove-Item (Join-Path $dados "modo-desenvolvedor.txt"), (Join-Path $dados "prints.txt")

Write-Host "`n== Desinstalação mantendo as preferências =="
Uninstall @()
Assert (Test-Path (Join-Path $env:LOCALAPPDATA "com.editmaster.desktop")) "as preferências foram mantidas"

Write-Host "`n== Desinstalação apagando as preferências =="
# Sem o programa instalado, o setup volta a sugerir a pasta de sempre.
$Folder = Join-Path $env:ProgramFiles "Edit Master"
Install @("/NOWHISPER")
Uninstall @("/DELETEDATA")
Assert (-not (Test-Path (Join-Path $env:LOCALAPPDATA "com.editmaster.desktop"))) "as preferências foram apagadas"
Assert (-not (Test-Path (Join-Path $env:LOCALAPPDATA "Edit Master"))) "os registros foram apagados"

Write-Host "`nSetup aprovado." -ForegroundColor Green
